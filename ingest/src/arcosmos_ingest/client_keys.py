"""API keys for first-party clients: Arcosmos's own apps (db/migrations/0010).

Every API route needs a key. The website calls the API with a key of its own, marked by
`api_keys.client`, which lets it name the visitor each request is for and create keys for
visitors. `create_or_rotate` makes that key, revoking the client's previous one.

Keys are made exactly as the API makes them (api/src/v1/keys.ts): `arc_` and 32 base62
characters drawn with the same rejection sampling, the first 10 characters as the prefix,
and only the SHA-256 (hex) stored.
"""
from __future__ import annotations

import hashlib
import re
import secrets
from dataclasses import dataclass

import psycopg

KEY_PREFIX = "arc_"
KEY_LENGTH = 32
ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
KEY_PATTERN = re.compile(r"arc_[0-9A-Za-z]{32}")
# api_keys.client's check constraint.
CLIENT_PATTERN = re.compile(r"[a-z][a-z0-9-]{0,62}")


class ClientKeyError(RuntimeError):
    pass


def generate_key() -> str:
    """A new random key, as keys.ts generateKey() makes one."""
    chars: list[str] = []
    while len(chars) < KEY_LENGTH:
        for byte in secrets.token_bytes(KEY_LENGTH * 2):
            # 248 is 4 * 62. Bytes from 248 up are skipped, so every character is equally likely.
            if byte < 248 and len(chars) < KEY_LENGTH:
                chars.append(ALPHABET[byte % 62])
    return KEY_PREFIX + "".join(chars)


def key_digest(key: str) -> str:
    """The key's SHA-256 in hex, as api_keys.secret_sha256 stores it."""
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def key_prefix(key: str) -> str:
    """`arc_` and six characters, shown to tell keys apart."""
    return key[: len(KEY_PREFIX) + 6]


@dataclass(frozen=True)
class ClientKey:
    id: str
    client: str
    prefix: str
    secret: str
    revoked_prefixes: list[str]


def create_or_rotate(conn: psycopg.Connection, client: str) -> ClientKey:
    """Create the client's key, revoking any active one, in one transaction."""
    if not CLIENT_PATTERN.fullmatch(client):
        raise ClientKeyError(
            f"{client!r} is not a client name: lowercase letters, digits and hyphens, "
            "starting with a letter, at most 63 characters (e.g. arcosmos-web)."
        )
    secret = generate_key()
    with conn.transaction():
        revoked = conn.execute(
            """
            update api_keys set revoked_at = now()
            where client = %s and revoked_at is null
            returning prefix
            """,
            (client,),
        ).fetchall()
        (key_id,) = conn.execute(
            """
            insert into api_keys (name, prefix, secret_sha256, client)
            values (%s, %s, %s, %s)
            returning id::text
            """,
            (f"First-party client {client}", key_prefix(secret), key_digest(secret), client),
        ).fetchone()
    return ClientKey(id=key_id, client=client, prefix=key_prefix(secret), secret=secret,
                     revoked_prefixes=[prefix for (prefix,) in revoked])
