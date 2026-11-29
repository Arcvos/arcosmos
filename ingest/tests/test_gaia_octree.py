import json
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from arcosmos_ingest import gaia_octree as go


def _slice(tmp: Path, n: int, seed: int = 1) -> Path:
    """A synthetic slice: stars within 1 kpc, more of them near the Sun, as gaia_slice writes."""
    rng = np.random.default_rng(seed)
    d = 1000 * rng.random(n) ** 2 + 1
    g = rng.uniform(3, 19, n)
    g[::97] = np.nan                       # a few without G
    bp = g + rng.uniform(0, 2, n)
    rp = g - rng.uniform(0, 2, n)
    bp[::53] = np.nan                      # a few without BP
    table = pa.table({
        "source_id": rng.choice(10 ** 15, n, replace=False).astype(np.int64),
        "ra": rng.uniform(0, 360, n),
        "dec": np.degrees(np.arcsin(rng.uniform(-1, 1, n))),
        "parallax": 1000 / d,
        "parallax_error": (1000 / d / rng.uniform(5, 50, n)).astype(np.float32),
        "pmra": np.zeros(n), "pmdec": np.zeros(n),
        "phot_g_mean_mag": g.astype(np.float32),
        "phot_bp_mean_mag": bp.astype(np.float32),
        "phot_rp_mean_mag": rp.astype(np.float32),
        "ruwe": rng.uniform(0.8, 2, n).astype(np.float32),
    })
    # Identical magnitudes, so ties are broken by source_id.
    table = table.set_column(7, "phot_g_mean_mag", pa.array(
        np.where(np.arange(n) % 10 == 0, np.float32(12), table["phot_g_mean_mag"].to_numpy(
            zero_copy_only=False))))
    shards = tmp / "slice" / "shards"
    shards.mkdir(parents=True)
    half = n // 2
    pq.write_table(table.slice(0, half), shards / "a.parquet")
    pq.write_table(table.slice(half), shards / "b.parquet")
    (tmp / "slice" / "summary.json").write_text(json.dumps({
        "catalog": "gaia-dr3", "source": "test", "build": "test", "cut": {}, "kept": n}))
    return tmp / "slice"


def _read(out: Path):
    index = json.loads((out / "index.json").read_text())
    nodes = {}
    for key in index["nodes"]["key"]:
        rec = np.fromfile(out / "nodes" / f"{key}.bin", go.RECORD)
        ids = np.fromfile(out / "ids" / f"{key}.bin", "<i8")
        nodes[key] = (rec, ids)
    return index, nodes


def _bounds(index, key):
    edge = index["root"]["edge"] / 2 ** (len(key) - 1)
    lo = np.array(index["root"]["min"], dtype=np.float64)
    for depth, digit in enumerate(key[1:], start=1):
        step = index["root"]["edge"] / 2 ** depth
        d = int(digit)
        lo += step * np.array([d >> 2 & 1, d >> 1 & 1, d & 1])
    return lo, lo + edge


@pytest.fixture
def small_slice(tmp_path):
    return _slice(tmp_path, 20_000)


def test_octree_invariants(small_slice, tmp_path):
    summary = go.build(slice_dir=small_slice, out=tmp_path / "out", capacity=100)
    index, nodes = _read(tmp_path / "out")
    assert summary["stars"] == 20_000 and index["stars"] == 20_000

    ids = np.concatenate([i for _, i in nodes.values()])
    assert len(ids) == len(np.unique(ids)) == 20_000

    sorted_mags = {}
    for key, (rec, _) in nodes.items():
        assert len(rec) <= 100
        lo, hi = _bounds(index, key)
        pos = np.stack([rec["x"], rec["y"], rec["z"]], axis=1).astype(np.float64)
        assert (pos >= lo - 1e-3).all() and (pos <= hi + 1e-3).all(), key
        m = np.where(np.isnan(rec["abs_g"]), 1e9, rec["abs_g"])
        assert (np.diff(m) >= 0).all(), key
        sorted_mags[key] = m

    for key, m in sorted_mags.items():
        parent = key[:-1]
        if len(key) > 1:
            assert len(sorted_mags[parent]) == 100, "only a full node has children"
            assert m[0] >= sorted_mags[parent][-1], key

    col = index["nodes"]
    root = col["key"].index("r")
    assert col["sub_count"][root] == 20_000
    assert sum(col["count"]) == 20_000


def test_out_of_core_matches_in_memory(small_slice, tmp_path, monkeypatch):
    go.build(slice_dir=small_slice, out=tmp_path / "mem", capacity=100)
    monkeypatch.setattr(go, "IN_CORE", 1_500)
    monkeypatch.setattr(go, "PART_ROWS", 3_000)
    go.build(slice_dir=small_slice, out=tmp_path / "disk", capacity=100)

    a_index, a_nodes = _read(tmp_path / "mem")
    b_index, b_nodes = _read(tmp_path / "disk")
    a_index.pop("ingest_version"), b_index.pop("ingest_version")
    assert a_index == b_index
    for key in a_nodes:
        assert a_nodes[key][0].tobytes() == b_nodes[key][0].tobytes(), key
        assert (a_nodes[key][1] == b_nodes[key][1]).all(), key


def test_records_hold_the_stars(small_slice, tmp_path):
    go.build(slice_dir=small_slice, out=tmp_path / "out", capacity=100)
    _, nodes = _read(tmp_path / "out")
    rec = np.concatenate([r for r, _ in nodes.values()])
    ids = np.concatenate([i for _, i in nodes.values()])
    table = pq.read_table(small_slice / "shards")
    order = np.argsort(table["source_id"].to_numpy())
    rows = order[np.searchsorted(table["source_id"].to_numpy()[order], ids)]
    src = {name: table[name].to_numpy(zero_copy_only=False)[rows] for name in table.column_names}
    assert (src["source_id"] == ids).all()

    d = 1000 / src["parallax"]
    ra, dec = np.radians(src["ra"]), np.radians(src["dec"])
    icrs = np.stack([d * np.cos(dec) * np.cos(ra), d * np.cos(dec) * np.sin(ra), d * np.sin(dec)])
    x, y, z = go.ICRS_TO_GALACTIC @ icrs
    assert np.allclose(rec["x"], x, atol=1e-3) and np.allclose(rec["z"], z, atol=1e-3)
    # Galactic axes: |position| is the distance.
    assert np.allclose(np.sqrt(x**2 + y**2 + z**2), d)

    want = src["phot_g_mean_mag"] + 5 * np.log10(src["parallax"]) - 10
    assert np.allclose(rec["abs_g"], want, atol=1e-4, equal_nan=True)
    color = src["phot_bp_mean_mag"] - src["phot_rp_mean_mag"]
    assert ((rec["bp_rp"] == go.NO_COLOR) == np.isnan(color)).all()
    ok = ~np.isnan(color)
    assert np.allclose(rec["bp_rp"][ok] / 1000, color[ok], atol=6e-4)


def test_key_of():
    assert go.key_of(0, 0, 0, 0) == "r"
    assert go.key_of(1, 1, 0, 1) == "r5"
    assert go.key_of(2, 3, 0, 2) == "r54"   # level 1: x1 y0 z1 = 5; level 2: x1 y0 z0 = 4
