"""What the methods are typed as. mypy checks the assert_type lines (`uv run mypy`); at run
time they do nothing, and the test only runs them against the fake API."""

from __future__ import annotations

from typing import assert_type

import pytest
from fake import Reply, error, fake_async_client, fake_client, page

from arcosmos import AmbiguousIdentifierError, AsyncPage, AsyncPaged, Measured, Page, quantity
from arcosmos.types import (
    AmbiguousIdentifierErrorDetails,
    MatchResponse,
    Measurement,
    Object,
    ObjectResponse,
    Position,
    Star,
    StarSearchResponse,
)

OBJECT: dict[str, object] = {"data": {"id": "x", "canonical_name": "Vega", "position": None, "measurements": []}, "metadata": {}}


def test_sync_methods_return_the_documents_types() -> None:
    astro, _ = fake_client([Reply(OBJECT), page([], None), Reply({"data": []})])
    obj = astro.objects.get("Vega")
    assert_type(obj, ObjectResponse)
    assert_type(obj["data"], Object)
    assert_type(obj["data"]["canonical_name"], str)
    assert_type(obj["data"]["position"], Position | None)
    assert_type(obj["data"]["measurements"], list[Measurement])

    stars = astro.stars.search(distance_max="5 pc")
    assert_type(stars, Page[StarSearchResponse, Star])
    assert_type(stars.data, list[Star])
    for star in stars:
        assert_type(star, Star)

    assert_type(astro.sky.match(positions=[{"ra": 1.0, "dec": 2.0, "epoch": 2016.0}], radius="1 arcsec"), MatchResponse)


@pytest.mark.anyio
async def test_async_methods_return_the_documents_types() -> None:
    astro, _ = fake_async_client([Reply(OBJECT), page([], None)])
    assert_type(await astro.objects.get("Vega"), ObjectResponse)
    stars = astro.stars.search(distance_max="5 pc")
    assert_type(stars, AsyncPaged[StarSearchResponse, Star])
    assert_type(await stars, AsyncPage[StarSearchResponse, Star])
    async for star in stars:
        assert_type(star, Star)


def test_errors_type_their_details() -> None:
    astro, _ = fake_client([error("ambiguous_identifier", "Ambiguous", {"candidates": []}, status=300)])
    with pytest.raises(AmbiguousIdentifierError) as caught:
        astro.objects.get("tau CMa")
    assert_type(caught.value.details, AmbiguousIdentifierErrorDetails)


def test_helpers_take_the_documents_types() -> None:
    measurement: Measurement = {
        "quantity": "parallax", "value": 1.0, "unit": "mas", "uncertainty": None,
        "source": {"catalog": "gaia-dr3", "release": "DR3", "record": "1"},
    }  # fmt: skip
    assert_type(quantity(measurement), Measured)
