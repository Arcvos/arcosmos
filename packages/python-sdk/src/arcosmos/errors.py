"""The errors the API answers with, one class per code. Generated from Arcosmos API v1
by scripts/generate.py: don't edit by hand.

Catch one by its class (`except NotFoundError as e`), or every answer the API gave with
ArcosmosError. A code added after this SDK was built arrives as an ArcosmosError with that code.
"""

from __future__ import annotations

from . import types
from ._exceptions import ArcosmosConnectionError, ArcosmosError


class AmbiguousIdentifierError(ArcosmosError):
    """The API's `ambiguous_identifier` error."""

    code: str = "ambiguous_identifier"
    details: types.AmbiguousIdentifierErrorDetails


class InvalidRequestError(ArcosmosError):
    """The request failed validation. `details.issues` says what is wrong."""

    code: str = "invalid_request"
    details: types.InvalidRequestErrorDetails


class ApiKeyRequiredError(ArcosmosError):
    """The request sent no API key. Every route needs one."""

    code: str = "api_key_required"
    details: None


class InvalidApiKeyError(ArcosmosError):
    """The request sent an API key that is malformed, unknown or revoked."""

    code: str = "invalid_api_key"
    details: None


class NotFoundError(ArcosmosError):
    """
    No object is known by the identifier, even ignoring case, spacing and punctuation.
    `details.suggestions` offers names that look like it; none is taken for it.
    """

    code: str = "not_found"
    details: types.UnknownIdentifierErrorDetails | None


class RateLimitedError(ArcosmosError):
    """
    The key made too many requests in a short time, or the address sent too many keys that don't
    work. Retry after the seconds `Retry-After` gives.
    """

    code: str = "rate_limited"
    details: None


class QuotaExceededError(ArcosmosError):
    """
    The account has used the requests its plan allows this month. `Retry-After` gives the seconds
    until the next month starts.
    """

    code: str = "quota_exceeded"
    details: types.QuotaExceededErrorDetails


class InternalError(ArcosmosError):
    """The API's `internal_error` error."""

    code: str = "internal_error"
    details: None


class UnavailableError(ArcosmosError):
    """The API's `unavailable` error."""

    code: str = "unavailable"
    details: None


class OutsideCoverageError(ArcosmosError):
    """The API's `outside_coverage` error."""

    code: str = "outside_coverage"
    details: None


class UnsupportedMediaTypeError(ArcosmosError):
    """The API's `unsupported_media_type` error."""

    code: str = "unsupported_media_type"
    details: None


class NotASystemError(ArcosmosError):
    """The API's `not_a_system` error."""

    code: str = "not_a_system"
    details: None


class NoPositionError(ArcosmosError):
    """The API's `no_position` error."""

    code: str = "no_position"
    details: None


class SignInRequiredError(ArcosmosError):
    """
    The route acts for a signed-in person, and the request named none, or a session that has expired
    or signed out. Only Arcosmos's website, acting for someone signed in there, gets this far.
    """

    code: str = "sign_in_required"
    details: None


class ForbiddenError(ArcosmosError):
    """The API's `forbidden` error."""

    code: str = "forbidden"
    details: None


class KeyLimitReachedError(ArcosmosError):
    """The account already holds as many unrevoked keys as it may. Revoke one first."""

    code: str = "key_limit_reached"
    details: None


#: The class for each code the API documents.
ERROR_CLASSES: dict[str, type[ArcosmosError]] = {
    "ambiguous_identifier": AmbiguousIdentifierError,
    "invalid_request": InvalidRequestError,
    "api_key_required": ApiKeyRequiredError,
    "invalid_api_key": InvalidApiKeyError,
    "not_found": NotFoundError,
    "rate_limited": RateLimitedError,
    "quota_exceeded": QuotaExceededError,
    "internal_error": InternalError,
    "unavailable": UnavailableError,
    "outside_coverage": OutsideCoverageError,
    "unsupported_media_type": UnsupportedMediaTypeError,
    "not_a_system": NotASystemError,
    "no_position": NoPositionError,
    "sign_in_required": SignInRequiredError,
    "forbidden": ForbiddenError,
    "key_limit_reached": KeyLimitReachedError,
}

__all__ = [
    "ArcosmosConnectionError",
    "ArcosmosError",
    "AmbiguousIdentifierError",
    "InvalidRequestError",
    "ApiKeyRequiredError",
    "InvalidApiKeyError",
    "NotFoundError",
    "RateLimitedError",
    "QuotaExceededError",
    "InternalError",
    "UnavailableError",
    "OutsideCoverageError",
    "UnsupportedMediaTypeError",
    "NotASystemError",
    "NoPositionError",
    "SignInRequiredError",
    "ForbiddenError",
    "KeyLimitReachedError",
]
