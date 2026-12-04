"""A fake API for the tests: each client answers from a list of replies, in order, and keeps
what it was sent."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

import anyio
import httpx

from arcosmos import Arcosmos, AsyncArcosmos

TEST_KEY = "arc_" + "t" * 32
BASE = "https://api.test/api/v1"


@dataclass
class Reply:
    """One answer: JSON, or text, with a status and headers."""

    json: Any = None
    status: int = 200
    text: str | None = None
    headers: dict[str, str] = field(default_factory=dict)


#: Instead of a reply: raise this, as a failed connection does.
Failure = type[httpx.TransportError]


class Hang:
    """Instead of a reply: never answer, until cancelled (async clients only)."""


@dataclass
class Sent:
    method: str
    url: str
    headers: dict[str, str]
    body: str | None

    @property
    def json(self) -> Any:
        assert self.body is not None
        return json.loads(self.body)


HEADERS = ("authorization", "accept", "content-type", "user-agent")


def _record(request: httpx.Request, sent: list[Sent]) -> None:
    body = request.content.decode() if request.content else None
    headers = {name: request.headers[name] for name in HEADERS if name in request.headers}
    sent.append(Sent(request.method, str(request.url), headers, body))


def _response(reply: Reply) -> httpx.Response:
    if reply.text is not None:
        return httpx.Response(reply.status, text=reply.text, headers=reply.headers)
    return httpx.Response(reply.status, json=reply.json, headers=reply.headers)


def _next(replies: list[Reply | Failure | Hang], request: httpx.Request) -> Reply | Failure | Hang:
    if not replies:
        raise AssertionError(f"No reply left for {request.method} {request.url}")
    return replies.pop(0)


def fake_client(
    replies: list[Reply | Failure | Hang], *, api_key: str | None = TEST_KEY, **options: Any
) -> tuple[Arcosmos, list[Sent]]:
    sent: list[Sent] = []
    queue = list(replies)

    def handle(request: httpx.Request) -> httpx.Response:
        _record(request, sent)
        reply = _next(queue, request)
        if isinstance(reply, Hang):
            raise AssertionError("A sync client can't hang: use a Failure")
        if isinstance(reply, type):
            raise reply("fake failure", request=request)
        return _response(reply)

    http = httpx.Client(transport=httpx.MockTransport(handle))
    return Arcosmos(api_key=api_key, base_url=BASE, http_client=http, **options), sent


def fake_async_client(
    replies: list[Reply | Failure | Hang], *, api_key: str | None = TEST_KEY, **options: Any
) -> tuple[AsyncArcosmos, list[Sent]]:
    sent: list[Sent] = []
    queue = list(replies)

    async def handle(request: httpx.Request) -> httpx.Response:
        _record(request, sent)
        reply = _next(queue, request)
        if isinstance(reply, Hang):
            await anyio.sleep_forever()
        if isinstance(reply, type):
            raise reply("fake failure", request=request)
        assert isinstance(reply, Reply)
        return _response(reply)

    http = httpx.AsyncClient(transport=httpx.MockTransport(handle))
    return AsyncArcosmos(api_key=api_key, base_url=BASE, http_client=http, **options), sent


def page(data: list[Any], next_cursor: str | None, total: int | None = None) -> Reply:
    """A page of a paged list, as the API sends one."""
    return Reply({"data": data, "metadata": {"page": {"limit": len(data), "total": total, "next_cursor": next_cursor}}})


def error(code: str, message: str, details: Any = None, *, status: int, headers: dict[str, str] | None = None) -> Reply:
    """An answer with the API's error envelope."""
    body: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        body["details"] = details
    return Reply({"error": body}, status=status, headers=headers or {})
