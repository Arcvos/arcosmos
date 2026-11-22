"""Gaia tiles: one row per source, and the checks on reading a tile."""

import pyarrow as pa
import pytest

from arcosmos_ingest.gaia_tiles import _drop_duplicates, _merge
from arcosmos_ingest.releases import IngestError


def table(ids, values):
    return pa.table({"source_id": pa.array(ids, pa.int64()), "ra": pa.array(values)})


def test_a_tile_without_duplicates_is_returned_unchanged():
    t = table([5, 3, 9], [1.0, 2.0, None])
    out, dropped = _drop_duplicates(t, "t")
    assert dropped == 0
    assert out is t


def test_identical_copies_are_dropped_keeping_first_rows_in_order():
    # 7 three times, as the HATS copy holds GaiaSource_029489-029738, and 2 twice.
    t = table([7, 4, 7, 2, 7, 2, 1], [0.5, 0.25, 0.5, None, 0.5, None, 3.0])
    out, dropped = _drop_duplicates(t, "t")
    assert dropped == 3
    assert out.to_pydict() == {"source_id": [7, 4, 2, 1], "ra": [0.5, 0.25, None, 3.0]}


def test_copies_with_different_values_are_refused():
    t = table([7, 4, 7], [0.5, 0.25, 0.5000000000000001])
    with pytest.raises(IngestError, match="different values"):
        _drop_duplicates(t, "t")


def test_a_null_and_a_value_differ():
    with pytest.raises(IngestError):
        _drop_duplicates(table([7, 7], [None, 0.5]), "t")


def test_ranges_closer_than_the_gap_merge():
    assert _merge([(10, 20), (0, 4), (21, 30), (100, 110)], gap=5) == [
        (0, 4), (10, 30), (100, 110)]
    assert _merge([(0, 4), (8, 12)], gap=5) == [(0, 12)]
