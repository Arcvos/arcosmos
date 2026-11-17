"""First-party client keys must be made exactly as the API makes keys (api/src/v1/keys.ts)."""
from __future__ import annotations

import pytest

from arcosmos_ingest.client_keys import (
    ALPHABET, CLIENT_PATTERN, KEY_PATTERN, ClientKeyError, create_or_rotate, generate_key,
    key_digest, key_prefix,
)


def test_keys_have_the_api_format_and_never_repeat():
    keys = [generate_key() for _ in range(200)]
    assert all(KEY_PATTERN.fullmatch(k) for k in keys)
    assert len(set(keys)) == len(keys)


def test_keys_use_every_character_of_the_alphabet():
    chars = {c for _ in range(200) for c in generate_key()[4:]}
    assert chars == set(ALPHABET)


def test_digest_matches_the_api():
    # The same vector as api/test/unit/keys.test.ts.
    assert (key_digest("arc_00000000000000000000000000000000")
            == "42b6a952761c2e7cb40158dabb04f5698682175c358765e2d2ffc1aeade0da6d")


def test_prefix_is_arc_and_six_characters():
    assert key_prefix("arc_3fK9xQ2mP8vL1nR7tY4wZ6bC0dE5gH9j") == "arc_3fK9xQ"


@pytest.mark.parametrize("name", ["arcosmos-web", "a", "web2"])
def test_accepts_client_names(name):
    assert CLIENT_PATTERN.fullmatch(name)


@pytest.mark.parametrize("name", ["", "Arcosmos", "2web", "web_app", "web app", "a" * 64])
def test_refuses_other_client_names_before_touching_the_database(name):
    with pytest.raises(ClientKeyError):
        create_or_rotate(None, name)  # type: ignore[arg-type]
