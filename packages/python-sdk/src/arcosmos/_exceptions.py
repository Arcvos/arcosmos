"""The two kinds of failure: an answer the API gave instead of data, and no answer at all."""

from __future__ import annotations

from typing import Any


class ArcosmosError(Exception):
    """An answer the API gave instead of data: `{"error": {"code", "message", "details"}}`.

    Each code the API documents has its own subclass in `arcosmos.errors`, with its `details`
    typed: `except AmbiguousIdentifierError as e: e.details["candidates"]`. A code added after
    this SDK was built arrives as an ArcosmosError, and an answer that isn't the API's (a
    proxy's) has the code `http_<status>`.
    """

    #: The HTTP status.
    status: int
    #: The API's error code, such as `not_found`.
    code: str
    #: The API's message.
    message: str
    #: What the code carries, such as `candidates` for `ambiguous_identifier`; None when nothing.
    details: Any
    #: Seconds to wait before trying again, from Retry-After; None when not given.
    retry_after: float | None

    def __init__(
        self, status: int, code: str, message: str, details: Any = None, retry_after: float | None = None
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details
        self.retry_after = retry_after

    def __str__(self) -> str:
        return f"{self.message} ({self.status} {self.code})"

    def __repr__(self) -> str:
        return f"{type(self).__name__}(status={self.status}, code={self.code!r}, message={self.message!r})"


class ArcosmosConnectionError(Exception):
    """A request that got no answer: the network failed, or it ran past its timeout."""

    #: Whether it was abandoned at its timeout, rather than failing.
    timed_out: bool

    def __init__(self, message: str, *, timed_out: bool = False) -> None:
        super().__init__(message)
        self.timed_out = timed_out
