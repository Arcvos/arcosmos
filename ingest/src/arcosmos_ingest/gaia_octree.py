"""A level-of-detail octree of Gaia stars, for the Gaia app's renderer.

Built from a slice (gaia_slice.py) into static files the app streams. Space is an octree
around the Sun, on the map's axes: heliocentric galactic cartesian, in parsecs, x toward the
galactic center, y along the Sun's orbit, z to the north galactic pole (the rotation is
stars.ts's, the Hipparcos catalogue's). A star sits at its published position, at 1000 /
parallax from the Sun.

Each node holds the `capacity` most luminous stars of its cube (by absolute G) that no
ancestor holds, brightest first; its children hold fainter ones. Detail is additive: a node
never replaces its parent's stars, it adds to them. So a renderer opens a node only when its
brightest star would show from the camera, and a zoom is never empty, since the bright stars
arrived with the parents. Each node also carries totals of its whole subtree (stars, light,
color, centroid), from which an unloaded subtree can be drawn as a glow.

Output, under <out>/:
  index.json          the root cube, the record layout, and every node with its counts
  nodes/<key>.bin     the node's stars, RECORD each, brightest first
  ids/<key>.bin       their Gaia DR3 source_ids, int64, in the same order, read on a pick

A node's key is "r" and then one digit 0-7 per level, each digit the child's octant:
4 × (x in the upper half) + 2 × (y in the upper half) + (z in the upper half).

The build works out of core. A node with more than IN_CORE stars below it takes its own
stars in one pass over its files, and splits the rest into its 8 children's files in a
second; a smaller subtree is loaded and built in memory, a level at a time. The whole
catalog will need this; a 1 kpc slice needs it once or twice.
"""

from __future__ import annotations

import json
import logging
import shutil
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.dataset as ds
import pyarrow.parquet as pq

from .config import ingest_version
from .releases import IngestError

log = logging.getLogger(__name__)

# One star, as the app reads it: 20 bytes, little-endian, 4-byte aligned.
RECORD = np.dtype([
    ("x", "<f4"), ("y", "<f4"), ("z", "<f4"),   # parsecs, heliocentric, galactic axes
    ("abs_g", "<f4"),                           # absolute G, mag; NaN without a G
    ("bp_rp", "<i2"),                           # BP - RP, millimag; NO_COLOR without one
    ("flags", "u1"),
    ("reserved", "u1"),
])
NO_COLOR = -32768
FLAG_RUWE = 1          # RUWE > 1.4: the astrometric solution fits poorly
FLAG_POE_UNDER_10 = 2  # parallax under 10 times its error: distance uncertain by over 10%
FLAGS = {"ruwe_over_1_4": FLAG_RUWE, "parallax_over_error_under_10": FLAG_POE_UNDER_10}

DEFAULT_CAPACITY = 32_768
MAX_LEVEL = 20          # 2^20 cells to an axis: a key of x, y and z fits in 63 bits
IN_CORE = 20_000_000    # stars a subtree may have to be built in memory (about 2.5 GB)
PART_ROWS = 4_000_000   # stars per work file

# ICRS to galactic, as stars.ts has it (ESA 1997, vol. 1, sec. 1.5.3).
ICRS_TO_GALACTIC = np.array([
    [-0.0548755604162154, -0.873437090234885, -0.4838350155487132],
    [0.4941094278755837, -0.4448296299600112, 0.746982244497219],
    [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
])

WORK_SCHEMA = pa.schema([
    ("source_id", pa.int64()), ("x", pa.float32()), ("y", pa.float32()),
    ("z", pa.float32()), ("abs_g", pa.float32()), ("bp_rp", pa.float32()),
    ("flags", pa.uint8()),
])


@dataclass(frozen=True)
class Root:
    """The root cube: its lowest corner and its edge, in parsecs."""
    min: float
    edge: float

    def cells(self, x: np.ndarray, y: np.ndarray, z: np.ndarray, level: int):
        """Each star's cell at `level`, as integer coordinates."""
        n = 1 << level
        scale = n / self.edge
        out = []
        for v in (x, y, z):
            c = np.floor((v.astype(np.float64) - self.min) * scale)
            out.append(np.clip(c, 0, n - 1).astype(np.int64))
        return out


def _read(path: Path) -> pa.Table:
    """A work file, read whole into memory: pyarrow would keep the file open on Windows, and
    the build deletes each file once read."""
    return pq.read_table(pa.BufferReader(path.read_bytes()))


def key_of(level: int, gx: int, gy: int, gz: int) -> str:
    digits = []
    for bit in range(level - 1, -1, -1):
        digits.append(str(((gx >> bit) & 1) << 2 | ((gy >> bit) & 1) << 1 | ((gz >> bit) & 1)))
    return "r" + "".join(digits)


class _Arrays:
    """Stars as numpy columns, brightest first (a star without G last), ties by source_id."""

    def __init__(self, table: pa.Table):
        cols = {name: table[name].to_numpy() for name in WORK_SCHEMA.names}
        m = cols["abs_g"]
        order = np.lexsort((cols["source_id"], np.where(np.isnan(m), np.inf, m)))
        for name, values in cols.items():
            setattr(self, name, values[order])
        self.n = len(order)


class _Builder:
    def __init__(self, out: Path, root: Root, capacity: int):
        self.out = out
        self.root = root
        self.capacity = capacity
        self.nodes: dict[str, dict[str, Any]] = {}
        self.stars = 0
        self.last_log = time.monotonic()

    # Writing a node -------------------------------------------------------------------

    def emit(self, key: str, a: _Arrays, idx: np.ndarray) -> None:
        """Writes the stars `idx` of `a`, brightest first, as node `key`."""
        rec = np.zeros(len(idx), RECORD)
        for name in ("x", "y", "z", "abs_g", "flags"):
            rec[name] = getattr(a, name)[idx]
        color = a.bp_rp[idx]
        rec["bp_rp"] = np.where(np.isnan(color), NO_COLOR,
                                np.clip(np.round(color * 1000), -32767, 32767)).astype("<i2")
        rec.tofile(self.out / "nodes" / f"{key}.bin")
        a.source_id[idx].astype("<i8").tofile(self.out / "ids" / f"{key}.bin")

        m = rec["abs_g"].astype(np.float64)
        lit = ~np.isnan(m)
        flux = np.where(lit, 10 ** (-0.4 * np.where(lit, m, 0)), 0.0)
        colored = lit & (rec["bp_rp"] != NO_COLOR)
        pos = np.stack([rec["x"], rec["y"], rec["z"]], axis=1).astype(np.float64)
        self.nodes[key] = {
            "count": len(idx),
            "abs_g_min": float(m[lit].min()) if lit.any() else None,
            "abs_g_max": float(m[lit].max()) if lit.any() else None,
            "flux": float(flux.sum()),
            "color_flux": float((flux * np.where(colored, color.astype(np.float64), 0)).sum()),
            "colored_flux": float(flux[colored].sum()),
            "pos_flux": (flux[:, None] * pos).sum(axis=0).tolist(),
        }
        self.stars += len(idx)
        if time.monotonic() - self.last_log > 10:
            self.last_log = time.monotonic()
            log.info("%s stars in %d nodes", f"{self.stars:,}", len(self.nodes))

    # In memory -------------------------------------------------------------------------

    def build_in_core(self, level: int, cell: tuple[int, int, int], a: _Arrays) -> None:
        """The subtree under the node at `level`, `cell`, holding every star of `a`."""
        n = a.n
        take = min(n, self.capacity) if level < MAX_LEVEL else n
        self.emit(key_of(level, *cell), a, np.arange(take))
        rem = np.arange(take, n)
        while len(rem) and level < MAX_LEVEL:
            level += 1
            gx, gy, gz = self.root.cells(a.x[rem], a.y[rem], a.z[rem], level)
            cell_key = (gx << (2 * level)) | (gy << level) | gz
            order = np.argsort(cell_key, kind="stable")   # keeps each cell's stars brightest first
            rem, cell_key = rem[order], cell_key[order]
            gx, gy, gz = gx[order], gy[order], gz[order]
            starts = np.flatnonzero(np.r_[True, cell_key[1:] != cell_key[:-1]])
            counts = np.diff(np.r_[starts, len(rem)])
            rank = np.arange(len(rem)) - np.repeat(starts, counts)
            taken = rank < self.capacity if level < MAX_LEVEL else np.ones(len(rem), bool)
            for s, c in zip(starts.tolist(), counts.tolist()):
                k = min(c, self.capacity) if level < MAX_LEVEL else c
                self.emit(key_of(level, int(gx[s]), int(gy[s]), int(gz[s])), a, rem[s:s + k])
            rem = rem[~taken]

    # Out of core -----------------------------------------------------------------------

    def build(self, level: int, cell: tuple[int, int, int], files: list[Path],
              count: int, work: Path) -> None:
        if count <= IN_CORE or level >= MAX_LEVEL:
            table = pa.concat_tables([_read(f) for f in files]) if files else \
                WORK_SCHEMA.empty_table()
            for f in files:
                f.unlink()
            if table.num_rows:
                self.build_in_core(level, cell, _Arrays(table))
            return

        key = key_of(level, *cell)
        log.info("node %s: %s stars, split on disk", key, f"{count:,}")
        # Pass 1: the node's own stars, the `capacity` brightest of all its files'. They're
        # among the union of each file's `capacity` brightest, so a file at a time will do.
        best: list[pa.Table] = []
        for f in files:
            b = _Arrays(_read(f))
            best.append(pa.table({name: getattr(b, name)[:self.capacity]
                                  for name in WORK_SCHEMA.names}, schema=WORK_SCHEMA))
        own = _Arrays(pa.concat_tables(best))
        self.emit(key, own, np.arange(min(own.n, self.capacity)))
        chosen = np.sort(own.source_id[:self.capacity])

        # Pass 2: the rest, split into the children's files.
        child_counts = [0] * 8
        child_files: list[list[Path]] = [[] for _ in range(8)]
        for i, f in enumerate(files):
            t = _read(f)
            sid = t["source_id"].to_numpy()
            t = t.filter(pa.array(~np.isin(sid, chosen)))
            gx, gy, gz = self.root.cells(t["x"].to_numpy(), t["y"].to_numpy(),
                                         t["z"].to_numpy(), level + 1)
            child = ((gx & 1) << 2) | ((gy & 1) << 1) | (gz & 1)
            for c in range(8):
                part = t.filter(pa.array(child == c))
                if not part.num_rows:
                    continue
                path = work / f"{key}{c}" / f"part-{i:05d}.parquet"
                path.parent.mkdir(parents=True, exist_ok=True)
                pq.write_table(part, path, compression="lz4")
                child_files[c].append(path)
                child_counts[c] += part.num_rows
            f.unlink()
        for c in range(8):
            if child_counts[c]:
                bits = (c >> 2 & 1, c >> 1 & 1, c & 1)
                self.build(level + 1, tuple(2 * v + b for v, b in zip(cell, bits)),
                           child_files[c], child_counts[c], work)


def _prepare(slice_dir: Path, work: Path) -> tuple[list[Path], int, float]:
    """The slice's stars as the octree carries them, in work files: their files, count and
    the largest coordinate."""
    dataset = ds.dataset(slice_dir / "shards", format="parquet")
    columns = ["source_id", "ra", "dec", "parallax", "parallax_error", "phot_g_mean_mag",
               "phot_bp_mean_mag", "phot_rp_mean_mag", "ruwe"]
    files: list[Path] = []
    pending: list[pa.Table] = []
    pending_rows = count = 0
    reach = 0.0
    (work / "r").mkdir(parents=True, exist_ok=True)

    def flush() -> None:
        nonlocal pending, pending_rows
        if not pending:
            return
        path = work / "r" / f"part-{len(files):05d}.parquet"
        pq.write_table(pa.concat_tables(pending), path, compression="lz4")
        files.append(path)
        pending, pending_rows = [], 0

    for batch in dataset.to_batches(columns=columns, batch_size=1_000_000):
        if not batch.num_rows:
            continue
        col = {name: batch.column(name).to_numpy(zero_copy_only=False) for name in columns}
        ra, dec = np.radians(col["ra"]), np.radians(col["dec"])
        plx = col["parallax"]
        d = 1000.0 / plx
        icrs = np.stack([d * np.cos(dec) * np.cos(ra), d * np.cos(dec) * np.sin(ra),
                         d * np.sin(dec)])
        x, y, z = ICRS_TO_GALACTIC @ icrs
        abs_g = col["phot_g_mean_mag"] + 5 * np.log10(plx) - 10
        bp_rp = col["phot_bp_mean_mag"] - col["phot_rp_mean_mag"]
        poe = plx / col["parallax_error"].astype(np.float64)
        flags = (np.where(col["ruwe"] > 1.4, FLAG_RUWE, 0)
                 | np.where(poe < 10, FLAG_POE_UNDER_10, 0)).astype(np.uint8)
        reach = max(reach, float(np.abs([x, y, z]).max()))
        pending.append(pa.table({
            "source_id": col["source_id"], "x": x.astype(np.float32),
            "y": y.astype(np.float32), "z": z.astype(np.float32),
            "abs_g": abs_g.astype(np.float32), "bp_rp": bp_rp.astype(np.float32),
            "flags": flags}, schema=WORK_SCHEMA))
        pending_rows += batch.num_rows
        count += batch.num_rows
        if pending_rows >= PART_ROWS:
            flush()
    flush()
    return files, count, reach


def build(*, slice_dir: Path, out: Path, capacity: int = DEFAULT_CAPACITY) -> dict[str, Any]:
    summary_path = slice_dir / "summary.json"
    if not summary_path.exists():
        raise IngestError(f"{slice_dir} holds no finished slice (no summary.json)")
    source = json.loads(summary_path.read_text())
    if out.exists() and any(out.iterdir()):
        raise IngestError(f"{out} isn't empty; an octree is built into a new directory")
    started = time.monotonic()
    work = out / "_work"
    (out / "nodes").mkdir(parents=True)
    (out / "ids").mkdir()

    log.info("preparing %s stars from %s", f"{source['kept']:,}", slice_dir)
    files, count, reach = _prepare(slice_dir, work)
    if count != source["kept"]:
        raise IngestError(f"read {count:,} stars from the slice, its summary says "
                          f"{source['kept']:,}")
    edge = 2.0 ** np.ceil(np.log2(2 * reach))
    root = Root(min=-edge / 2, edge=float(edge))
    log.info("%s stars, the farthest coordinate %.1f pc: root cube %g pc on a side",
             f"{count:,}", reach, edge)

    builder = _Builder(out, root, capacity)
    builder.build(0, (0, 0, 0), files, count, work)
    shutil.rmtree(work, ignore_errors=True)
    if builder.stars != count:
        raise IngestError(f"wrote {builder.stars:,} stars, the slice has {count:,}")

    # Subtree totals, from the deepest nodes up.
    keys = sorted(builder.nodes, key=lambda k: (len(k), k))
    sub = {k: {"count": v["count"], "flux": v["flux"], "color_flux": v["color_flux"],
               "colored_flux": v["colored_flux"], "pos_flux": list(v["pos_flux"])}
           for k, v in builder.nodes.items()}
    for k in reversed(keys):
        if len(k) > 1:
            parent, s = sub[k[:-1]], sub[k]
            parent["count"] += s["count"]
            parent["flux"] += s["flux"]
            parent["color_flux"] += s["color_flux"]
            parent["colored_flux"] += s["colored_flux"]
            parent["pos_flux"] = [p + q for p, q in zip(parent["pos_flux"], s["pos_flux"])]

    def rounded(v: float | None, digits: int = 3) -> float | None:
        return None if v is None else round(v, digits)

    index = {
        "format": "arcosmos-gaia-octree",
        "version": 1,
        "catalog": "gaia-dr3",
        "frame": "heliocentric galactic cartesian: x to the galactic center, y along the "
                 "Sun's orbit, z to the north galactic pole",
        "unit": "pc",
        "epoch": "J2016.0",
        "distance": "1000 / parallax, no zero-point correction",
        "root": {"min": [root.min] * 3, "edge": root.edge},
        "capacity": capacity,
        "max_level": MAX_LEVEL,
        "record": {
            "bytes": RECORD.itemsize,
            "fields": [
                {"name": "x", "offset": 0, "type": "float32", "unit": "pc"},
                {"name": "y", "offset": 4, "type": "float32", "unit": "pc"},
                {"name": "z", "offset": 8, "type": "float32", "unit": "pc"},
                {"name": "abs_g", "offset": 12, "type": "float32", "unit": "mag",
                 "description": "G + 5 log10(parallax / mas) - 10, no extinction; NaN "
                                "without a G"},
                {"name": "bp_rp", "offset": 16, "type": "int16", "unit": "mmag",
                 "description": f"BP - RP; {NO_COLOR} without one"},
                {"name": "flags", "offset": 18, "type": "uint8", "values": FLAGS},
            ],
            "order": "brightest first (absolute G), ties by source_id",
            "ids": "ids/<key>.bin: the source_ids, int64, in the same order",
        },
        "stars": count,
        "source": {k: source[k] for k in ("catalog", "source", "build", "cut", "kept")},
        "nodes": {
            "key": keys,
            "count": [builder.nodes[k]["count"] for k in keys],
            "abs_g_min": [rounded(builder.nodes[k]["abs_g_min"]) for k in keys],
            "abs_g_max": [rounded(builder.nodes[k]["abs_g_max"]) for k in keys],
            "sub_count": [sub[k]["count"] for k in keys],
            "sub_flux": [float(f"{sub[k]['flux']:.6g}") for k in keys],
            "sub_bp_rp": [rounded(sub[k]["color_flux"] / sub[k]["colored_flux"])
                          if sub[k]["colored_flux"] > 0 else None for k in keys],
            "sub_centroid": [[round(p / sub[k]["flux"], 2) for p in sub[k]["pos_flux"]]
                             if sub[k]["flux"] > 0 else None for k in keys],
        },
        "ingest_version": ingest_version(),
    }
    (out / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    levels = [len(k) - 1 for k in keys]
    return {
        "out": str(out),
        "stars": count,
        "nodes": len(keys),
        "levels": max(levels) + 1,
        "root_edge_pc": root.edge,
        "full_nodes": sum(1 for k in keys if builder.nodes[k]["count"] >= capacity),
        "index_kb": round((out / "index.json").stat().st_size / 1024),
        "nodes_gb": round(sum(f.stat().st_size for f in (out / "nodes").iterdir()) / 1e9, 2),
        "minutes": round((time.monotonic() - started) / 60, 1),
    }
