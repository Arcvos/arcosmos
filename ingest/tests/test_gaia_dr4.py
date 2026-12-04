"""Gaia DR4 tiles: ESA's regions, placing strays, keeping the companion aligned."""

import numpy as np
import pyarrow as pa
import pytest

from arcosmos_ingest.gaia_dr4 import (AP_XP_READ, COMPANION_NAMES, CORE_NAMES,
                                      GAIA_SOURCE_READ, INDEX_COLUMN, EsaFile, assign_tiles,
                                      merge_strays, parse_listing, region_tile)
from arcosmos_ingest.gaia_tiles import Tile
from arcosmos_ingest.releases import IngestError


def index29(order: int, npix: int, offset: int = 0) -> int:
    return (npix << (2 * (29 - order))) + offset


def test_regions_name_healpix_pixels():
    assert region_tile("233") == Tile(2, 47)
    assert region_tile("0010") == Tile(3, 4)
    assert region_tile("B333") == Tile(3, 11 * 64 + 63)
    assert region_tile("7000120") == Tile(6, 28696)  # measured: rows of this region lie there


@pytest.mark.parametrize("bad", ["", "C00", "0004", "a12"])
def test_other_names_are_refused(bad):
    with pytest.raises(IngestError):
        region_tile(bad)


def test_a_file_knows_its_region():
    f = EsaFile("Gaia/gdr4/GaiaSource/data/region=03210/sector_001/GaiaSource_03210_001_001"
                ".parquet", 1, "x")
    assert f.region == "03210"


def test_positions_are_assigned_to_the_tile_holding_them():
    # Base pixels 1-11 whole; base pixel 0 split into order-1 pixels 0-2, and its pixel 3
    # split into order-2 pixels 12-15.
    tiles = {Tile(0, n) for n in range(1, 12)} | {Tile(1, n) for n in range(3)} | {
        Tile(2, n) for n in range(12, 16)}
    points = np.array([index29(0, 7, 5), index29(1, 2, 9), index29(2, 13), index29(2, 15, 1)])
    orders, npixes = assign_tiles(points, tiles)
    assert orders.tolist() == [0, 1, 2, 2]
    assert npixes.tolist() == [7, 2, 13, 15]


def test_a_position_in_no_tile_is_refused():
    with pytest.raises(IngestError, match="in no tile"):
        assign_tiles(np.array([index29(0, 4)]), {Tile(0, 3)})


def tile_tables(ids, index):
    core = pa.table({"source_id": pa.array(ids, pa.int64()),
                     INDEX_COLUMN: pa.array(index, pa.int64()),
                     "ra": pa.array([float(i) for i in ids])})
    core = core.replace_schema_metadata({"catalog": "gaia-dr4"})
    companion = pa.table({"source_id": pa.array(ids, pa.int64()),
                          "teff": pa.array([1000.0 * i for i in ids], pa.float32())})
    return core, companion


def test_strays_join_their_tile_in_order_and_aligned():
    core, companion = tile_tables([1, 3], [10, 30])
    incoming = pa.table({"source_id": pa.array([2], pa.int64()),
                         INDEX_COLUMN: pa.array([20], pa.int64()), "ra": [2.0],
                         "teff": pa.array([2000.0], pa.float32()),
                         "_target_order": [0], "_target_npix": [0], "_from_region": ["1"]})
    out_core, out_companion = merge_strays(core, companion, incoming)
    assert out_core.to_pydict() == {"source_id": [1, 2, 3], INDEX_COLUMN: [10, 20, 30],
                                    "ra": [1.0, 2.0, 3.0]}
    assert out_companion.to_pydict() == {"source_id": [1, 2, 3],
                                         "teff": [1000.0, 2000.0, 3000.0]}
    assert out_core.schema.metadata == core.schema.metadata


def test_no_strays_leaves_the_tile_as_it_is():
    core, companion = tile_tables([1, 3], [10, 30])
    assert merge_strays(core, companion, None) == (core, companion)


def test_a_misaligned_companion_is_refused():
    core, _ = tile_tables([1, 3], [10, 30])
    _, companion = tile_tables([3, 1], [30, 10])
    with pytest.raises(IngestError, match="aligned"):
        merge_strays(core, companion, None)


LISTING = b"""<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>gaia-dr4</Name>
<IsTruncated>%s</IsTruncated>
<Contents><Key>Gaia/gdr4/X/data/region=000/sector_001/X_000_001_001.parquet</Key>
<ETag>&quot;4b7c&quot;</ETag><Size>11955306</Size></Contents>
<Contents><Key>Gaia/gdr4/X/data/notes.txt</Key><ETag>&quot;99&quot;</ETag><Size>3</Size></Contents>
%s</ListBucketResult>"""


def test_a_listing_page_gives_its_parquet_files_and_the_next_marker():
    files, marker = parse_listing(LISTING % (b"true", b"<NextMarker>m</NextMarker>"))
    assert files == [EsaFile("Gaia/gdr4/X/data/region=000/sector_001/X_000_001_001.parquet",
                             11955306, "4b7c")]
    assert marker == "m"
    assert parse_listing(LISTING % (b"false", b""))[1] is None
    # Without NextMarker, the next page starts after the last key listed.
    assert parse_listing(LISTING % (b"true", b""))[1] == "Gaia/gdr4/X/data/notes.txt"


def test_every_output_column_comes_from_somewhere_once():
    assert len(CORE_NAMES) == 44 and len(set(CORE_NAMES)) == 44
    assert len(COMPANION_NAMES) == 56 and len(set(COMPANION_NAMES)) == 56
    made = {"dr3_source_id", INDEX_COLUMN, "in_qso_candidates", "in_galaxy_candidates"}
    read = set(GAIA_SOURCE_READ) | set(AP_XP_READ) | {INDEX_COLUMN} - {"healpix29"}
    assert set(CORE_NAMES + COMPANION_NAMES) - made <= read
    assert not (set(GAIA_SOURCE_READ) & set(AP_XP_READ)) - {"source_id"}


# --- Pass 2 can be stopped and rerun -----------------------------------------------------------

import json
from pathlib import Path

import pyarrow.parquet as pq

from arcosmos_ingest import gaia_dr4


class FakeStore:
    bucket = "test"

    def __init__(self):
        self.objects = {}

    def head(self, key):
        found = self.objects.get(key)
        return None if found is None else {"ContentLength": found["bytes"],
                                           "Metadata": found["metadata"]}

    def put(self, key, source, sha256, *, compress, metadata):
        self.objects[key] = {"bytes": source.stat().st_size, "rows": pq.read_metadata(source).num_rows,
                             "metadata": metadata | {"sha256": sha256}}


def staged_job(tmp_path: Path) -> gaia_dr4._Job:
    job = gaia_dr4._Job(esa=None, store=FakeStore(), name="t", stage=tmp_path,
                        sources={"0": {"gaia_source": []}, "1": {"gaia_source": []}},
                        tiles={"0": Tile(0, 0), "1": Tile(0, 1)}, fingerprint="f")
    core, companion = tile_tables([1, 3], [index29(0, 0, 10), index29(0, 0, 30)])
    gaia_dr4.write_tile(core, job.staged("core", "0"))
    gaia_dr4.write_tile(companion, job.staged("companion", "0"))
    for region in ("0", "1"):
        job.staged("done", region).parent.mkdir(parents=True, exist_ok=True)
        job.staged("done", region).write_text(json.dumps({"sources": f"s{region}"}))
    return job


def stray():
    return pa.table({"source_id": pa.array([2], pa.int64()),
                     INDEX_COLUMN: pa.array([index29(0, 0, 20)], pa.int64()), "ra": [2.0],
                     "teff": pa.array([2000.0], pa.float32()), "_target_order": [0],
                     "_target_npix": [0], "_from_region": ["1"]})


def test_uploading_leaves_the_stage_unchanged_and_a_rerun_skips(tmp_path):
    job = staged_job(tmp_path)
    before = {k: job.staged(k, "0").read_bytes() for k in ("core", "companion")}
    first = gaia_dr4._publish_tile(job, "0", stray())
    assert not first["skipped"] and first["core"]["rows"] == 3
    assert {o["rows"] for o in job.store.objects.values()} == {3}
    assert {k: job.staged(k, "0").read_bytes() for k in ("core", "companion")} == before
    assert not list((tmp_path / "out").rglob("*.parquet"))
    assert gaia_dr4._publish_tile(job, "0", stray())["skipped"]


def test_a_stage_that_fails_the_checks_is_staged_again(tmp_path):
    job = staged_job(tmp_path)
    _, short = tile_tables([1], [index29(0, 0, 10)])  # as a run stopped mid-rewrite left it
    gaia_dr4.write_tile(short, job.staged("companion", "0"))
    with pytest.raises(IngestError, match="stages it again"):
        gaia_dr4._publish_tile(job, "0", stray())
    assert not job.staged("done", "0").exists()
    assert not job.store.objects


def test_links_keep_renumbered_sources_once_each():
    dr3 = np.array([9, 4, 5, 7, 7, 2], dtype=np.int64)
    dr4 = np.array([90, 4, 50, 70, 71, 20], dtype=np.int64)  # 4 kept its number; 7 split in two
    ids, targets, ambiguous = gaia_dr4.renumbered_links(dr3, dr4)
    assert ids.tolist() == [2, 5, 9]
    assert targets.tolist() == [20, 50, 90]
    assert ambiguous == 1
