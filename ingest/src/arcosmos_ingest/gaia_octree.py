"""A level-of-detail octree of Gaia stars, for the Gaia app's renderer.

Built from a slice (gaia_slice.py) into static files the app streams. Space is an octree
around the Sun, on the map's axes: heliocentric galactic cartesian, in parsecs, x toward the
galactic center, y along the Sun's orbit, z to the north galactic pole, in Astropy's Galactic
frame (stars.ts turns by the same rotation, @arcosmos/astronomy's). A star sits at its published position, at the
distance the slice gives: 1000 / parallax for Gaia DR3, and for Gaia DR4 1000 / its corrected
parallax or else GSP-Phot's model distance (gaia_slice.py). A `max_distance_pc` leaves out
stars placed farther.

Each node holds the `capacity` most luminous stars of its cube (by absolute G) that no
ancestor holds, brightest first; its children hold fainter ones. Detail is additive: a node
never replaces its parent's stars, it adds to them. So a renderer opens a node only when its
brightest star would show from the camera, and a zoom is never empty, since the bright stars
arrived with the parents. Each node also carries totals of its whole subtree (stars, light,
color, centroid), from which an unloaded subtree can be drawn as a glow.

Output, under <out>/:
  index.json          the root cube, the record layout, and every node with its counts
  nodes/<key>.bin     the node's stars, RECORD each, brightest first
  ids/<key>.bin       their source_ids (the slice's release), int64, in the same order, read
                      on a pick
  dr3/<key>.bin       Gaia DR4 only: each star's Gaia DR3 source_id (dr3_source_id), 0 where
                      it has none, for the app to find the stars it draws itself

A node's key is "r" and then one digit 0-7 per level, each digit the child's octant:
4 × (x in the upper half) + 2 × (y in the upper half) + (z in the upper half).

The build works out of core. A node with more than IN_CORE stars below it takes its own
stars in one pass over its files, and splits the rest into its 8 children's files in a
second; a smaller subtree is loaded and built in memory, a level at a time. The whole
catalog will need this; a 1 kpc slice needs it once or twice.
"""

from __future__ import annotations

import functools
import json
import logging
import shutil
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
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
FLAG_MODEL_DISTANCE = 4         # DR4: placed by GSP-Phot's model distance, not its parallax
FLAG_UNRELIABLE_ASTROMETRY = 8  # DR4: ESA flags the astrometry as unreliable
FLAG_UNRELIABLE_G = 16          # DR4: ESA flags the G-band mean flux as unreliable
FLAGS = {"ruwe_over_1_4": FLAG_RUWE, "parallax_over_error_under_10": FLAG_POE_UNDER_10}
# For DR4, bit 2 is set by the placing distance's own uncertainty: a parallax under 10 times
# its error, or GSP-Phot's 16th-84th percentile half-width over 10% of its distance.
DR4_FLAGS = {"ruwe_over_1_4": FLAG_RUWE, "distance_uncertain_over_10_percent": FLAG_POE_UNDER_10,
             "model_distance": FLAG_MODEL_DISTANCE,
             "unreliable_astrometry": FLAG_UNRELIABLE_ASTROMETRY,
             "unreliable_g_photometry": FLAG_UNRELIABLE_G}

DEFAULT_CAPACITY = 32_768
MAX_LEVEL = 20          # 2^20 cells to an axis: a key of x, y and z fits in 63 bits
IN_CORE = 20_000_000    # stars a subtree may have to be built in memory (about 2.5 GB)
PART_ROWS = 4_000_000   # stars per work file


@functools.cache
def icrs_to_galactic() -> np.ndarray:
    """ICRS to galactic: the rotation Astropy turns a SkyCoord by, as the app's stars.ts has it
    from @arcosmos/astronomy. Each column is where an ICRS axis lands. Octrees built before
    2026-12-04 used the Hipparcos catalogue's rotation (ESA 1997, vol. 1, sec. 1.5.3), about
    25 mas away."""
    from astropy.coordinates import SkyCoord   # here, so the CLI's other commands don't load it

    axes = SkyCoord(x=[1, 0, 0], y=[0, 1, 0], z=[0, 0, 1], unit="pc",
                    representation_type="cartesian", frame="icrs")
    return axes.galactic.cartesian.xyz.to_value("pc")

WORK_SCHEMA = pa.schema([
    ("source_id", pa.int64()), ("x", pa.float32()), ("y", pa.float32()),
    ("z", pa.float32()), ("abs_g", pa.float32()), ("bp_rp", pa.float32()),
    ("flags", pa.uint8()),
])
# A DR4 slice's stars also carry their DR3 source_id, 0 where none.
DR4_WORK_SCHEMA = WORK_SCHEMA.append(pa.field("dr3_source_id", pa.int64()))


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
        cols = {name: table[name].to_numpy() for name in table.column_names}
        m = cols["abs_g"]
        order = np.lexsort((cols["source_id"], np.where(np.isnan(m), np.inf, m)))
        for name, values in cols.items():
            setattr(self, name, values[order])
        self.n = len(order)


class _Builder:
    def __init__(self, out: Path, root: Root, capacity: int, schema: pa.Schema):
        self.out = out
        self.root = root
        self.capacity = capacity
        self.schema = schema
        self.dr3 = "dr3_source_id" in schema.names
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
        if self.dr3:
            a.dr3_source_id[idx].astype("<i8").tofile(self.out / "dr3" / f"{key}.bin")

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

    # The passes are methods of their own so that nothing they read is still referenced while
    # the children are built: a level that kept its node's stars through the recursion held
    # the whole catalog's top levels in memory at once.

    def build(self, level: int, cell: tuple[int, int, int], files: list[Path],
              count: int, work: Path) -> None:
        if count <= IN_CORE or level >= MAX_LEVEL:
            a = self._load(files)
            if a is not None:
                self.build_in_core(level, cell, a)
            return

        key = key_of(level, *cell)
        log.info("node %s: %s stars, split on disk", key, f"{count:,}")
        chosen = self._own_stars(key, files)
        child_files, child_counts = self._split(key, level, files, chosen, work)
        del chosen
        for c in range(8):
            if child_counts[c]:
                bits = (c >> 2 & 1, c >> 1 & 1, c & 1)
                self.build(level + 1, tuple(2 * v + b for v, b in zip(cell, bits)),
                           child_files[c], child_counts[c], work)

    def _load(self, files: list[Path]) -> _Arrays | None:
        """Every star of `files`, which are deleted once read."""
        if not files:
            return None
        table = pa.concat_tables([_read(f) for f in files])
        for f in files:
            f.unlink()
        return _Arrays(table) if table.num_rows else None

    def _own_stars(self, key: str, files: list[Path]) -> np.ndarray:
        """Pass 1: writes node `key`, the `capacity` brightest stars of all `files`, and returns
        their sorted source_ids. They're among the union of each file's `capacity` brightest,
        so a file at a time will do."""
        best: list[pa.Table] = []
        for f in files:
            b = _Arrays(_read(f))
            # Copied: a table made from a slice of a numpy array keeps the whole array alive.
            best.append(pa.table({name: getattr(b, name)[:self.capacity].copy()
                                  for name in self.schema.names}, schema=self.schema))
        own = _Arrays(pa.concat_tables(best))
        self.emit(key, own, np.arange(min(own.n, self.capacity)))
        return np.sort(own.source_id[:self.capacity])

    def _split(self, key: str, level: int, files: list[Path], chosen: np.ndarray, work: Path
               ) -> tuple[list[list[Path]], list[int]]:
        """Pass 2: the stars of `files` not `chosen`, split into the eight children's files,
        each file deleted once split."""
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
        return child_files, child_counts


DR3_COLUMNS = ["source_id", "ra", "dec", "parallax", "parallax_error", "phot_g_mean_mag",
               "phot_bp_mean_mag", "phot_rp_mean_mag", "ruwe"]
DR4_COLUMNS = ["source_id", "dr3_source_id", "ra", "dec", "distance", "distance_lower",
               "distance_upper", "model_distance", "parallax", "parallax_error",
               "tentative_parallax_bias", "phot_g_mean_mag", "phot_bp_mean_mag",
               "phot_rp_mean_mag", "ruwe", "unreliable_astrometry", "unreliable_g_photometry"]


def _place(col: dict[str, np.ndarray], dr4: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Each star's distance in pc, absolute G and flags."""
    ruwe = np.where(col["ruwe"] > 1.4, FLAG_RUWE, 0)
    if not dr4:
        plx = col["parallax"]
        poe = plx / col["parallax_error"].astype(np.float64)
        flags = ruwe | np.where(poe < 10, FLAG_POE_UNDER_10, 0)
        return 1000.0 / plx, col["phot_g_mean_mag"] + 5 * np.log10(plx) - 10, flags
    d = col["distance"]
    model = col["model_distance"]
    poe = (col["parallax"] - col["tentative_parallax_bias"]) / col["parallax_error"]
    with np.errstate(invalid="ignore"):
        spread = (col["distance_upper"] - col["distance_lower"]) / 2 / d
        uncertain = np.where(model, ~(spread <= 0.1), poe < 10)   # NaN bounds: uncertain
    flags = (ruwe | np.where(uncertain, FLAG_POE_UNDER_10, 0)
             | np.where(model, FLAG_MODEL_DISTANCE, 0)
             | np.where(col["unreliable_astrometry"], FLAG_UNRELIABLE_ASTROMETRY, 0)
             | np.where(col["unreliable_g_photometry"], FLAG_UNRELIABLE_G, 0))
    return d, col["phot_g_mean_mag"] + 5 - 5 * np.log10(d), flags


def _prepare(slice_dir: Path, work: Path, *, dr4: bool, max_distance_pc: float | None
             ) -> tuple[list[Path], int, int, float]:
    """The slice's stars as the octree carries them, in work files: their files, the rows
    read, the stars kept (within `max_distance_pc`) and the largest coordinate."""
    dataset = ds.dataset(slice_dir / "shards", format="parquet")
    columns = DR4_COLUMNS if dr4 else DR3_COLUMNS
    schema = DR4_WORK_SCHEMA if dr4 else WORK_SCHEMA
    files: list[Path] = []
    pending: list[pa.Table] = []
    pending_rows = read = count = 0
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
        read += batch.num_rows
        col = {}
        for name in columns:
            values = batch.column(name)
            if pa.types.is_boolean(values.type):
                values = pc.fill_null(values, False)
            elif pa.types.is_integer(values.type):
                values = pc.fill_null(values, 0)    # a DR4 star with no DR3 source: 0
            elif pa.types.is_floating(values.type):
                values = pc.cast(values, pa.float64())
            col[name] = values.to_numpy(zero_copy_only=False)
        d, abs_g, flags = _place(col, dr4)
        keep = np.ones(len(d), bool) if max_distance_pc is None else d <= max_distance_pc
        if not keep.any():
            continue
        col = {name: values[keep] for name, values in col.items()}
        d, abs_g, flags = d[keep], abs_g[keep], flags[keep]
        ra, dec = np.radians(col["ra"]), np.radians(col["dec"])
        icrs = np.stack([d * np.cos(dec) * np.cos(ra), d * np.cos(dec) * np.sin(ra),
                         d * np.sin(dec)])
        x, y, z = icrs_to_galactic() @ icrs
        bp_rp = col["phot_bp_mean_mag"] - col["phot_rp_mean_mag"]
        reach = max(reach, float(np.abs([x, y, z]).max()))
        work_cols = {
            "source_id": col["source_id"], "x": x.astype(np.float32),
            "y": y.astype(np.float32), "z": z.astype(np.float32),
            "abs_g": abs_g.astype(np.float32), "bp_rp": bp_rp.astype(np.float32),
            "flags": flags.astype(np.uint8)}
        if dr4:
            work_cols["dr3_source_id"] = col["dr3_source_id"]
        pending.append(pa.table(work_cols, schema=schema))
        pending_rows += int(keep.sum())
        count += int(keep.sum())
        if pending_rows >= PART_ROWS:
            flush()
    flush()
    return files, read, count, reach


def _effective_cut(cut: dict[str, Any], max_distance_pc: float | None) -> dict[str, Any]:
    """The slice's cut, with the octree's own distance limit where that is nearer."""
    cut = dict(cut)
    if max_distance_pc is not None and (cut.get("max_distance_pc") is None
                                        or max_distance_pc < cut["max_distance_pc"]):
        cut["max_distance_pc"] = max_distance_pc
        cut["min_parallax_mas"] = 1000.0 / max_distance_pc
    return cut


def build(*, slice_dir: Path, out: Path, capacity: int = DEFAULT_CAPACITY,
          max_distance_pc: float | None = None) -> dict[str, Any]:
    summary_path = slice_dir / "summary.json"
    if not summary_path.exists():
        raise IngestError(f"{slice_dir} holds no finished slice (no summary.json)")
    source = json.loads(summary_path.read_text())
    if source["catalog"] not in ("gaia-dr3", "gaia-dr4"):
        raise IngestError(f"{slice_dir} is a slice of {source['catalog']}, which the octree "
                          "doesn't read")
    if max_distance_pc is not None and max_distance_pc <= 0:
        raise IngestError("the distance must be positive")
    dr4 = source["catalog"] == "gaia-dr4"
    if out.exists() and any(out.iterdir()):
        raise IngestError(f"{out} isn't empty; an octree is built into a new directory")
    started = time.monotonic()
    work = out / "_work"
    (out / "nodes").mkdir(parents=True)
    (out / "ids").mkdir()
    if dr4:
        (out / "dr3").mkdir()

    log.info("preparing %s stars from %s", f"{source['kept']:,}", slice_dir)
    files, read, count, reach = _prepare(slice_dir, work, dr4=dr4,
                                         max_distance_pc=max_distance_pc)
    if read != source["kept"]:
        raise IngestError(f"read {read:,} stars from the slice, its summary says "
                          f"{source['kept']:,}")
    if not count:
        raise IngestError("no star of the slice lies within the distance")
    # The Sun sits a third of the way along each axis of the root cube, not at its middle. At
    # the middle it would be a corner of eight cubes at every level, so every large node around
    # the camera's starting place would hold a few stars parsecs from it, bright from there,
    # beside thousands of faint distant ones, and the app's selection (lod.ts), which takes a
    # node whole by its brightest star, would spend its budget on them: from the starting
    # camera, the full DR4 octree could draw only stars brighter than about G = 3.3. A third
    # (0.0101... in binary) keeps the Sun a third of a cube's edge from the nearest face at
    # every level.
    edge = 2.0 ** np.ceil(np.log2(3 * reach))
    root = Root(min=-edge / 3, edge=float(edge))
    log.info("%s stars (%s beyond the distance left out), the farthest coordinate %.1f pc: "
             "root cube %g pc on a side", f"{count:,}", f"{read - count:,}", reach, edge)

    builder = _Builder(out, root, capacity, DR4_WORK_SCHEMA if dr4 else WORK_SCHEMA)
    builder.build(0, (0, 0, 0), files, count, work)
    shutil.rmtree(work, ignore_errors=True)
    if builder.stars != count:
        raise IngestError(f"wrote {builder.stars:,} stars, but {count:,} were read")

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

    if dr4:
        distance = ("1000 / (parallax - tentative_parallax_bias) where that is at least "
                    f"{source['cut']['min_parallax_over_error']:g} times parallax_error and "
                    "the astrometry isn't flagged unreliable; else GSP-Phot's model distance, "
                    "distance_gspphot (flag model_distance)")
        abs_g = ("G + 5 - 5 log10(distance / pc), no extinction; NaN without a G")
    else:
        distance = "1000 / parallax, no zero-point correction"
        abs_g = "G + 5 log10(parallax / mas) - 10, no extinction; NaN without a G"
    index = {
        "format": "arcosmos-gaia-octree",
        "version": 1,
        "catalog": source["catalog"],
        "frame": "heliocentric galactic cartesian (Astropy's Galactic frame): x to the "
                 "galactic center, y along the Sun's orbit, z to the north galactic pole",
        "unit": "pc",
        "epoch": "J2017.5" if dr4 else "J2016.0",
        "distance": distance,
        "cut": _effective_cut(source["cut"], max_distance_pc),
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
                 "description": abs_g},
                {"name": "bp_rp", "offset": 16, "type": "int16", "unit": "mmag",
                 "description": f"BP - RP; {NO_COLOR} without one"},
                {"name": "flags", "offset": 18, "type": "uint8",
                 "values": DR4_FLAGS if dr4 else FLAGS},
            ],
            "order": "brightest first (absolute G), ties by source_id",
            "ids": "ids/<key>.bin: the source_ids, int64, in the same order",
            **({"dr3_ids": "dr3/<key>.bin: each star's Gaia DR3 source_id (dr3_source_id), "
                           "int64, in the same order; 0 where it has none"} if dr4 else {}),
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
        "left_out": read - count,
        "nodes": len(keys),
        "levels": max(levels) + 1,
        "root_edge_pc": root.edge,
        "full_nodes": sum(1 for k in keys if builder.nodes[k]["count"] >= capacity),
        "index_kb": round((out / "index.json").stat().st_size / 1024),
        "nodes_gb": round(sum(f.stat().st_size for f in (out / "nodes").iterdir()) / 1e9, 2),
        "minutes": round((time.monotonic() - started) / 60, 1),
    }
