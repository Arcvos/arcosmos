"""Gaia DR4's exoplanet candidates: finding hosts by pixel, loading ESA's tables."""

import pyarrow as pa
import pytest

from arcosmos_ingest.gaia_tiles import Tile
from arcosmos_ingest.releases import IngestError
from arcosmos_ingest.sources.gaia_dr4_candidates import (HOST_KEYS, index29_range, pg_type, rings,
                                                         rows_of, tile_of)


def test_an_order_12_pixel_spans_its_order_29_indices():
    start, end = index29_range(5)
    assert end - start == 4 ** 17
    assert start == 5 * 4 ** 17
    assert index29_range(6)[0] == end


def test_a_pixel_is_found_in_the_tile_holding_it():
    tiles = {Tile(3, 100), Tile(12, 7)}
    assert tile_of(tiles, 7) == Tile(12, 7)
    assert tile_of(tiles, 100 << 18) == Tile(3, 100)  # an order-12 pixel inside order-3 pixel 100
    assert tile_of(tiles, (100 << 18) + 12345) == Tile(3, 100)
    assert tile_of(tiles, 8) is None


def test_rings_grow_outward_without_repeating():
    first, second = rings([1000], 2)
    assert len(first) == 8  # a pixel away from the base pixels' corners has 8 neighbours
    assert 1000 not in first and 1000 not in second
    assert not first & second
    assert len(second) == 16


def test_arrow_types_map_to_postgresql():
    assert pg_type(pa.int64(), "t.c") == "bigint"
    assert pg_type(pa.float32(), "t.c") == "real"
    assert pg_type(pa.list_(pa.float32()), "t.c") == "real[]"
    assert pg_type(pa.bool_(), "t.c") == "boolean"
    with pytest.raises(IngestError):
        pg_type(pa.date32(), "t.c")


def test_empty_strings_load_as_null():
    table = pa.table({"id": pa.array([1, 2], pa.int64()), "comments": ["", "REJECTED"],
                      "values": pa.array([[0.5], []], pa.list_(pa.float32()))})
    assert list(rows_of(table)) == [(1, None, [0.5]), (2, "REJECTED", [])]


def test_hosts_own_columns_are_documented():
    assert [name for name, _, _ in HOST_KEYS] == ["candidate_source_id", "found_by"]
    assert all(doc for _, _, doc in HOST_KEYS)
