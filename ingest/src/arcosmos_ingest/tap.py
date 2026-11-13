"""ADQL queries run as asynchronous TAP (UWS) jobs, for bulk harvests.

The service queues each query and runs it without an HTTP request held open, so a long
query can't hit a gateway timeout. The client waits for the job, streams its result to a
file, then deletes the job. One job runs at a time, with a pause between submissions.
"""

from __future__ import annotations

import hashlib
import logging
import os
import time
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlencode, urljoin, urlsplit, urlunsplit

import httpx

from .downloads import CHUNK, DownloadedFile, with_retries

log = logging.getLogger(__name__)

FINISHED = {"COMPLETED", "ERROR", "ABORTED"}


class TapError(RuntimeError):
    """The service rejected or failed the query itself; retrying won't help."""


class TapStalled(TapError):
    """A job ran far longer than it should; it's aborted and submitted again."""


def error_message(body: bytes) -> str | None:
    """The QUERY_STATUS message when `body` is a VOTable reporting an error, else None.

    Services answer a failed query with a VOTable even when CSV was requested.
    """
    head = body.lstrip()[:200].lower()
    if not (head.startswith(b"<?xml") or head.startswith(b"<votable")):
        return None
    try:
        root = ET.fromstring(body)
    except ET.ParseError:
        return body[:500].decode("utf-8", "replace")
    status = root.find(".//{*}INFO[@name='QUERY_STATUS']")
    if status is None or status.get("value") == "OK":
        return None
    return (status.text or "").strip() or status.get("value")


class TapService:
    # Planned queries finish in seconds to a few minutes. One that runs for this long has
    # stalled upstream (seen on SIMBAD), and the same query resubmitted usually completes.
    def __init__(self, base_url: str, client: httpx.Client, *, pause: float = 1.0,
                 max_wait: float = 20 * 60, stall_attempts: int = 3):
        self.base_url = base_url.rstrip("/")
        self.client = client
        self.pause = pause
        self.max_wait = max_wait
        self.stall_attempts = stall_attempts
        self._last_finished = 0.0

    def replay_url(self, query: str, fmt: str) -> str:
        """A synchronous URL for the same query, recorded as each file's source."""
        return f"{self.base_url}/sync?" + urlencode(
            {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": fmt, "QUERY": query})

    def run(self, query: str, dest: Path, *, fmt: str = "csv", maxrec: int | None = None,
            attempts: int = 4) -> DownloadedFile:
        """Run `query` as an async job and stream its result to `dest`."""

        def once() -> DownloadedFile:
            wait = self.pause - (time.monotonic() - self._last_finished)
            if wait > 0:
                time.sleep(wait)
            job = self._submit(query, fmt, maxrec)
            try:
                self._wait(job, query)
                return self._download(job, dest, query, fmt)
            finally:
                self._delete(job)
                self._last_finished = time.monotonic()

        for stall in range(1, self.stall_attempts + 1):
            try:
                return with_retries(dest.name, attempts, once)
            except TapStalled as exc:
                if stall == self.stall_attempts:
                    raise
                log.warning("%s: %s; submitting it again", dest.name, exc)
        raise AssertionError("unreachable")

    def _job_url(self, location: str) -> str:
        # Services can name the job by a relative URL or over plain HTTP behind HTTPS.
        url = urlsplit(urljoin(f"{self.base_url}/async/", location))
        base = urlsplit(self.base_url)
        if url.hostname == base.hostname and url.scheme != base.scheme:
            url = url._replace(scheme=base.scheme)
        return urlunsplit(url)

    def _submit(self, query: str, fmt: str, maxrec: int | None) -> str:
        data = {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": fmt, "QUERY": query,
                "PHASE": "RUN"}
        if maxrec is not None:
            data["MAXREC"] = str(maxrec)
        response = self.client.post(f"{self.base_url}/async", data=data,
                                    follow_redirects=False)
        if response.status_code in (301, 302, 303) and "location" in response.headers:
            return self._job_url(response.headers["location"])
        response.raise_for_status()
        message = error_message(response.content)
        raise TapError(message or f"job creation answered HTTP {response.status_code} "
                                  "without a job URL")

    def _wait(self, job: str, query: str) -> None:
        started = time.monotonic()
        delay = 1.0
        nudged = False
        while True:
            response = self.client.get(f"{job}/phase")
            response.raise_for_status()
            phase = response.text.strip().upper()
            if phase in FINISHED:
                break
            if phase == "PENDING" and not nudged:
                # PHASE=RUN at creation is optional for services; start it explicitly.
                self._set_phase(job, "RUN")
                nudged = True
            if time.monotonic() - started > self.max_wait:
                self._set_phase(job, "ABORT")
                raise TapStalled(f"still {phase.lower()} after {self.max_wait / 60:.0f} minutes")
            time.sleep(delay)
            delay = min(delay * 1.5, 15.0)
        if phase != "COMPLETED":
            detail = self.client.get(f"{job}/error")
            message = error_message(detail.content) or detail.text[:500].strip()
            raise TapError(f"query {phase.lower()}: {message or 'no detail given'}")

    def _download(self, job: str, dest: Path, query: str, fmt: str) -> DownloadedFile:
        part = dest.with_name(dest.name + ".part")
        digest = hashlib.sha256()
        size = 0
        with self.client.stream("GET", f"{job}/results/result") as response:
            response.raise_for_status()
            with open(part, "wb") as out:
                for chunk in response.iter_bytes(CHUNK):
                    out.write(chunk)
                    digest.update(chunk)
                    size += len(chunk)
        if fmt != "votable":
            with open(part, "rb") as f:
                message = error_message(f.read(1 << 16))
            if message:
                part.unlink(missing_ok=True)
                raise TapError(message)
        os.replace(part, dest)
        return DownloadedFile(
            name=dest.name,
            source_url=self.replay_url(query, fmt),
            sha256=digest.hexdigest(),
            bytes=size,
            retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
        )

    def _set_phase(self, job: str, phase: str) -> None:
        # UWS answers with a redirect to the job, which isn't needed.
        response = self.client.post(f"{job}/phase", data={"PHASE": phase},
                                    follow_redirects=False)
        if response.status_code >= 400:
            response.raise_for_status()

    def _delete(self, job: str) -> None:
        try:
            self.client.delete(job, follow_redirects=False)
        except httpx.HTTPError as exc:
            log.debug("could not delete job %s: %s", job, exc)
