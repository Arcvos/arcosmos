from __future__ import annotations

import csv
import hashlib
import io
import logging
import os
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import httpx

log = logging.getLogger(__name__)

RETRYABLE_STATUS = {429, 500, 502, 503, 504}
CHUNK = 1 << 20


@dataclass(frozen=True)
class DownloadedFile:
    name: str
    source_url: str
    sha256: str
    bytes: int
    retrieved_at: str  # ISO 8601, UTC

    def to_json(self) -> dict:
        return self.__dict__.copy()


def http_client(connect_timeout: float = 30.0) -> httpx.Client:
    # TAP servers can think for a while before sending the first byte of a large table.
    return httpx.Client(
        timeout=httpx.Timeout(30.0, connect=connect_timeout, read=600.0), follow_redirects=True
    )


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


def _retry_delay(attempt: int, response: httpx.Response | None) -> float:
    if response is not None:
        retry_after = response.headers.get("retry-after", "")
        if retry_after.isdigit():
            return min(float(retry_after), 300.0)
    return 5.0 * 2 ** (attempt - 1)


def _with_retries(label: str, attempts: int, fn):
    for attempt in range(1, attempts + 1):
        try:
            return fn()
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code not in RETRYABLE_STATUS or attempt == attempts:
                raise
            delay = _retry_delay(attempt, exc.response)
            log.warning("%s: HTTP %s, retrying in %.0fs", label, exc.response.status_code, delay)
        except httpx.TransportError as exc:
            if attempt == attempts:
                raise
            delay = _retry_delay(attempt, None)
            log.warning("%s: %s, retrying in %.0fs", label, exc, delay)
        time.sleep(delay)
    raise AssertionError("unreachable")


def fetch(
    client: httpx.Client, url: str, dest: Path, *, params: dict[str, str] | None = None,
    attempts: int = 4,
) -> DownloadedFile:
    """GET `url` and stream the body to `dest`, hashing as it goes."""

    def once() -> DownloadedFile:
        part = dest.with_name(dest.name + ".part")
        digest = hashlib.sha256()
        size = 0
        with client.stream("GET", url, params=params) as response:
            response.raise_for_status()
            source_url = str(response.url)
            with open(part, "wb") as out:
                for chunk in response.iter_bytes(CHUNK):
                    out.write(chunk)
                    digest.update(chunk)
                    size += len(chunk)
        os.replace(part, dest)
        return DownloadedFile(
            name=dest.name,
            source_url=source_url,
            sha256=digest.hexdigest(),
            bytes=size,
            retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
        )

    log.info("downloading %s", dest.name)
    result = _with_retries(dest.name, attempts, once)
    log.info("downloaded %s (%.1f MB)", dest.name, result.bytes / 1e6)
    return result


def tap_sync(
    client: httpx.Client, tap_url: str, query: str, dest: Path, *, fmt: str = "csv",
    attempts: int = 4,
) -> DownloadedFile:
    """Run a synchronous TAP query and stream the result to `dest`."""
    return fetch(client, tap_url, dest, params={"query": query, "format": fmt},
                 attempts=attempts)


def tap_count(client: httpx.Client, tap_url: str, table: str, *, attempts: int = 4) -> int:
    """Row count as the upstream service reports it, to check a download arrived whole."""

    def once() -> int:
        response = client.get(
            tap_url, params={"query": f"select count(*) as n from {table}", "format": "csv"}
        )
        response.raise_for_status()
        rows = list(csv.reader(io.StringIO(response.text)))
        if len(rows) != 2 or len(rows[1]) != 1:
            raise ValueError(f"Unexpected count response for {table}: {response.text[:200]!r}")
        return int(rows[1][0])

    return _with_retries(f"count {table}", attempts, once)
