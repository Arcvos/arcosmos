"""The clients: Arcosmos (sync) and AsyncArcosmos, over one request core that builds the URL
from the path and query, sends the key, retries what can be retried, and turns the API's error
envelope into an exception."""

from __future__ import annotations

import copy
import json
import math
import numbers
import os
import random
import re
import sys
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from email.utils import parsedate_to_datetime
from importlib.metadata import PackageNotFoundError, version
from itertools import count
from types import TracebackType
from typing import Any, Self, SupportsFloat
from urllib.parse import quote

import anyio
import httpx

from ._exceptions import ArcosmosConnectionError, ArcosmosError
from ._operations import OPERATIONS, OperationSpec
from ._paging import AsyncPaged, Page
from ._resources import AsyncResources, Resources
from ._values import Measured
from .errors import ERROR_CLASSES

#: The API's production address, with its version.
DEFAULT_BASE_URL = "https://api.arcosmos.space/api/v1"
#: Seconds to wait for each attempt, as httpx counts it (to connect, and between reads).
DEFAULT_TIMEOUT = 60.0
#: How many times to retry a request the API couldn't answer for now.
DEFAULT_MAX_RETRIES = 2
#: The longest Retry-After the client waits for itself, in seconds. Longer, the error is raised.
MAX_RETRY_AFTER = 60.0
#: The first backoff after a failed attempt, in seconds; each retry doubles it.
BACKOFF = 0.5
#: Statuses that say the API couldn't answer for now, so the same request may succeed later.
TRANSIENT = {502, 503, 504}
#: Characters a path segment or query value keeps as they are, as JavaScript's encodeURIComponent.
SAFE = "!*'()"

try:
    __version__ = version("arcosmos")
except PackageNotFoundError:  # pragma: no cover - running from a checkout
    __version__ = "0.0.0"

USER_AGENT = f"arcosmos-python/{__version__}"


@dataclass(frozen=True)
class Quota:
    """The month's quota, as the last counted response gave it."""

    #: Requests the plan allows each calendar month (UTC).
    limit: int
    #: Requests left this month, after that response. Approximate while others are in flight.
    remaining: int
    #: When the month ends and the count starts again.
    resets_at: datetime


def _sleep(seconds: float) -> None:
    time.sleep(seconds)


async def _async_sleep(seconds: float) -> None:
    await anyio.sleep(seconds)


def _backoff(attempt: int) -> float:
    """The wait before retry `attempt` (from 0): exponential, with jitter so clients spread out."""
    return BACKOFF * 2.0**attempt * (0.75 + random.random() / 2)


def decimal(value: SupportsFloat) -> str:
    """A number as plain decimal text, never in exponent form, which the API's patterns refuse."""
    if isinstance(value, numbers.Integral):
        return str(int(value))
    number = float(value)
    if not math.isfinite(number):
        raise ValueError(f"A query value must be a finite number, not {number}")
    text = repr(number)
    return format(Decimal(text), "f") if "e" in text or "E" in text else text


def _is_quantity(value: object) -> bool:
    units = sys.modules.get("astropy.units")
    return units is not None and isinstance(value, units.Quantity)


def _quantity_text(name: str, value: Any, units: tuple[str, ...]) -> str:
    """A quantity in a unit the parameter takes: its own when it is one, else the first."""
    from ._values import unit

    if not value.isscalar:
        raise TypeError(f"{name} takes one quantity, not an array")
    for symbol in units:
        if value.unit == unit(symbol):
            return f"{decimal(float(value.value))} {symbol}"
    return f"{decimal(float(value.to(unit(units[0])).value))} {units[0]}"


def _value_text(name: str, value: object, units: tuple[str, ...] | None) -> str:
    if isinstance(value, Measured):
        raise TypeError(
            f"{name} is a bound, not a measurement: give it a Quantity without an uncertainty (its .value)"
        )
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        return value
    if _is_quantity(value):
        if units is None:
            raise TypeError(f"{name} takes no quantity")
        return _quantity_text(name, value, units)
    if isinstance(value, numbers.Real):
        return decimal(value)
    if isinstance(value, Sequence):
        return ",".join(_value_text(name, item, units) for item in value)
    raise TypeError(f"{name} can't be sent as {type(value).__name__}")


def _json_value(name: str, value: object, units: tuple[str, ...] | None) -> object:
    """A body field as JSON: a quantity as text, a sequence as a list."""
    if isinstance(value, Measured) or _is_quantity(value):
        return _value_text(name, value, units)
    if isinstance(value, Mapping):
        return dict(value)
    if isinstance(value, Sequence) and not isinstance(value, str):
        return list(value)
    return value


def url_of(base_url: str, operation: str, path: Mapping[str, str] | None, query: Mapping[str, object] | None) -> str:
    """The URL of an operation: its path with the parameters filled in, then the query."""
    spec = OPERATIONS[operation]
    params = path or {}

    def fill(name: str) -> str:
        value = params.get(name)
        if not isinstance(value, str) or value == "":
            raise TypeError(f"{operation} needs {name}")
        return quote(value, safe=SAFE)

    route = re.sub(r"\{(\w+)\}", lambda m: fill(m.group(1)), spec["path"])
    pairs = []
    for name, value in (query or {}).items():
        if value is None:
            continue
        if name not in spec["query"]:
            raise TypeError(f"{operation} takes no query parameter {name}")
        pairs.append(f"{name}={quote(_value_text(name, value, spec['query'][name]), safe=SAFE)}")
    return f"{base_url.rstrip('/')}{route}{'?' + '&'.join(pairs) if pairs else ''}"


def _retry_after(response: httpx.Response) -> float | None:
    """Seconds from a Retry-After header: a number of seconds or an HTTP date."""
    header = response.headers.get("retry-after")
    if header is None:
        return None
    try:
        return max(0.0, float(header))
    except ValueError:
        pass
    try:
        when = parsedate_to_datetime(header)
    except (TypeError, ValueError):
        return None
    return max(0.0, (when - datetime.now(timezone.utc)).total_seconds())


def _error_of(response: httpx.Response) -> ArcosmosError:
    retry_after = _retry_after(response)
    try:
        body = response.json()
        error = body.get("error") if isinstance(body, dict) else None
        if isinstance(error, dict) and isinstance(error.get("code"), str) and isinstance(error.get("message"), str):
            cls = ERROR_CLASSES.get(error["code"], ArcosmosError)
            return cls(response.status_code, error["code"], error["message"], error.get("details"), retry_after)
    except ValueError:
        pass  # Not the API's envelope: a proxy's or the platform's answer.
    message = response.text.strip()[:200] or response.reason_phrase or f"HTTP {response.status_code}"
    return ArcosmosError(response.status_code, f"http_{response.status_code}", message, None, retry_after)


class _Shared:
    """What a client and the copies `with_options` makes share."""

    quota: Quota | None = None


class _Core:
    """What both clients share: the key, the address, the options and the quota."""

    base_url: str
    timeout: float
    max_retries: int

    def __init__(self, api_key: str | None, base_url: str | None, timeout: float, max_retries: int) -> None:
        key = api_key if api_key is not None else os.environ.get("ARCOSMOS_API_KEY")
        if not key:
            raise ValueError(
                "An API key is needed: pass api_key, or set ARCOSMOS_API_KEY. Get one at https://arcosmos.space/api-keys"
            )
        self._api_key = key
        self.base_url = base_url or DEFAULT_BASE_URL
        self.timeout = timeout
        self.max_retries = max_retries
        self._shared = _Shared()

    @property
    def quota(self) -> Quota | None:
        """The month's quota from the last response that carried it; None before one has."""
        return self._shared.quota

    def _prepare(
        self, operation: str, path: Mapping[str, str] | None, query: Mapping[str, object] | None,
        body: Mapping[str, object] | None,
    ) -> tuple[OperationSpec, str, dict[str, str], bytes | None]:
        if operation not in OPERATIONS:
            raise ValueError(f"The API has no operation {operation!r}")
        spec = OPERATIONS[operation]
        url = url_of(self.base_url, operation, path, query)
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Accept": "application/vnd.apache.arrow.stream" if spec["response"] == "arrow" else "application/json",
            "User-Agent": USER_AGENT,
        }
        content = None
        if body is not None:
            fields = {}
            for name, value in body.items():
                if value is None:
                    continue
                fields[name] = _json_value(name, value, spec["body"].get(name))
            headers["Content-Type"] = "application/json"
            content = json.dumps(fields, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
        return spec, url, headers, content

    def _read_quota(self, response: httpx.Response) -> None:
        limit = response.headers.get("x-quota-limit")
        remaining = response.headers.get("x-quota-remaining")
        reset = response.headers.get("x-quota-reset")
        if limit is None or remaining is None or reset is None:
            return
        try:
            resets_at = datetime.fromisoformat(reset.replace("Z", "+00:00"))
            self._shared.quota = Quota(int(limit), int(remaining), resets_at)
        except ValueError:
            return

    def _wait(self, error: ArcosmosError, attempt: int, max_retries: int) -> float | None:
        """How long to wait before trying again, or None to raise the error."""
        if attempt >= max_retries:
            return None
        if error.code == "rate_limited":
            if error.retry_after is None:
                return _backoff(attempt)
            return error.retry_after if error.retry_after <= MAX_RETRY_AFTER else None
        if error.status in TRANSIENT:
            if error.retry_after is not None and error.retry_after <= MAX_RETRY_AFTER:
                return error.retry_after
            return _backoff(attempt)
        return None

    def _with(self, timeout: float | None, max_retries: int | None) -> Self:
        clone = copy.copy(self)
        if timeout is not None:
            clone.timeout = timeout
        if max_retries is not None:
            clone.max_retries = max_retries
        return clone


def _connection_error(method: str, url: str, timeout: float, error: httpx.TransportError) -> ArcosmosConnectionError:
    if isinstance(error, httpx.TimeoutException):
        return ArcosmosConnectionError(f"{method} {url} got no answer within {timeout} s", timed_out=True)
    return ArcosmosConnectionError(f"{method} {url} failed: {error}")


class Arcosmos(Resources, _Core):
    """The Arcosmos API, sync: `Arcosmos()` reads ARCOSMOS_API_KEY, or pass `api_key`.

    ```python
    from arcosmos import Arcosmos

    with Arcosmos() as astro:
        proxima = astro.objects.get("Proxima Centauri")
        for star in astro.objects.nearby("Proxima Centauri", radius="10 ly"):
            ...
    ```

    Every method returns the API's JSON as it sends it (dicts typed by `arcosmos.types`). A
    paged list returns a Page: the first page, which iterates over every result.
    """

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        timeout: float = DEFAULT_TIMEOUT,
        max_retries: int = DEFAULT_MAX_RETRIES,
        http_client: httpx.Client | None = None,
    ) -> None:
        _Core.__init__(self, api_key, base_url, timeout, max_retries)
        self._http = http_client if http_client is not None else httpx.Client()
        self._owns_http = http_client is None
        self._attach_resources(self)

    def with_options(self, *, timeout: float | None = None, max_retries: int | None = None) -> Self:
        """A copy with other options, sharing the connection: `astro.with_options(timeout=5)`."""
        clone = self._with(timeout, max_retries)
        clone._owns_http = False
        clone._attach_resources(clone)
        return clone

    def request(
        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,
        body: Mapping[str, object] | None = None,
    ) -> Any:
        """Sends any operation by its operationId and returns its answer:
        `request("getType", path={"otype": "LP?"})`. Raises an ArcosmosError when the API
        answers with an error, and an ArcosmosConnectionError when it doesn't answer."""
        return self._call(operation, path=path, query=query, body=body)

    def _call(
        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,
        body: Mapping[str, object] | None = None,
    ) -> Any:
        spec, url, headers, content = self._prepare(operation, path, query, body)
        method = spec["method"]
        for attempt in count():
            try:
                response = self._http.request(method, url, headers=headers, content=content, timeout=self.timeout)
            except httpx.TransportError as e:
                if attempt < self.max_retries:
                    _sleep(_backoff(attempt))
                    continue
                raise _connection_error(method, url, self.timeout, e) from e
            self._read_quota(response)
            if response.is_success:
                return response.content if spec["response"] == "arrow" else response.json()
            error = _error_of(response)
            wait = self._wait(error, attempt, self.max_retries)
            if wait is None:
                raise error
            _sleep(wait)
        raise AssertionError("unreachable")  # pragma: no cover

    def _paged(
        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,
    ) -> Page[Any, Any]:
        def fetch(cursor: str) -> Any:
            return self._call(operation, path=path, query={**(query or {}), "cursor": cursor})

        return Page(self._call(operation, path=path, query=query), fetch)

    def close(self) -> None:
        """Closes the connection, unless it was passed in as `http_client`."""
        if self._owns_http:
            self._http.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self, kind: type[BaseException] | None, error: BaseException | None, traceback: TracebackType | None
    ) -> None:
        self.close()


class AsyncArcosmos(AsyncResources, _Core):
    """The Arcosmos API, async: `AsyncArcosmos()` reads ARCOSMOS_API_KEY, or pass `api_key`.

    ```python
    from arcosmos import AsyncArcosmos

    async with AsyncArcosmos() as astro:
        proxima = await astro.objects.get("Proxima Centauri")
        async for star in astro.objects.nearby("Proxima Centauri", radius="10 ly"):
            ...
    ```

    Runs on asyncio or trio. A paged list returns an AsyncPaged: await it for the first page,
    iterate it for every result.
    """

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        timeout: float = DEFAULT_TIMEOUT,
        max_retries: int = DEFAULT_MAX_RETRIES,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        _Core.__init__(self, api_key, base_url, timeout, max_retries)
        self._http = http_client if http_client is not None else httpx.AsyncClient()
        self._owns_http = http_client is None
        self._attach_resources(self)

    def with_options(self, *, timeout: float | None = None, max_retries: int | None = None) -> Self:
        """A copy with other options, sharing the connection: `astro.with_options(timeout=5)`."""
        clone = self._with(timeout, max_retries)
        clone._owns_http = False
        clone._attach_resources(clone)
        return clone

    async def request(
        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,
        body: Mapping[str, object] | None = None,
    ) -> Any:
        """Sends any operation by its operationId and returns its answer:
        `await request("getType", path={"otype": "LP?"})`."""
        return await self._call(operation, path=path, query=query, body=body)

    async def _call(
        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,
        body: Mapping[str, object] | None = None,
    ) -> Any:
        spec, url, headers, content = self._prepare(operation, path, query, body)
        method = spec["method"]
        for attempt in count():
            try:
                response = await self._http.request(
                    method, url, headers=headers, content=content, timeout=self.timeout
                )
            except httpx.TransportError as e:
                if attempt < self.max_retries:
                    await _async_sleep(_backoff(attempt))
                    continue
                raise _connection_error(method, url, self.timeout, e) from e
            self._read_quota(response)
            if response.is_success:
                return response.content if spec["response"] == "arrow" else response.json()
            error = _error_of(response)
            wait = self._wait(error, attempt, self.max_retries)
            if wait is None:
                raise error
            await _async_sleep(wait)
        raise AssertionError("unreachable")  # pragma: no cover

    def _paged(
        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,
    ) -> AsyncPaged[Any, Any]:
        async def fetch(cursor: str | None) -> Any:
            page_query = query if cursor is None else {**(query or {}), "cursor": cursor}
            return await self._call(operation, path=path, query=page_query)

        return AsyncPaged(fetch)

    async def close(self) -> None:
        """Closes the connection, unless it was passed in as `http_client`."""
        if self._owns_http:
            await self._http.aclose()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self, kind: type[BaseException] | None, error: BaseException | None, traceback: TracebackType | None
    ) -> None:
        await self.close()
