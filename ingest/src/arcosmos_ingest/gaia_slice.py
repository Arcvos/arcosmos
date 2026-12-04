"""A slice of a Gaia subset on local disk: the stars a 3D map can place, out to a distance.

The Gaia app (frontend/src/components/apps/gaia/) is being built to draw the whole catalog,
streamed as level-of-detail nodes. Its renderer is developed against local files first, cut
from a published build of a subset on R2 by this job: Gaia DR3's (gaia_tiles.py) or Gaia
DR4's (gaia_dr4.py).

**Gaia DR3.** A star is kept when its parallax is measured well enough to place it in 3D
(parallax / parallax_error >= `min_parallax_over_error`) and, given a `max_distance_pc`, puts
it within that distance (parallax >= 1000 / max_distance_pc, in mas). A star with a noisier
parallax would be drawn somewhere along its line of sight that its measurement doesn't
support. No zero-point correction is applied (Lindegren et al. 2021: about -0.02 mas).

**Gaia DR4** (GAIA_DR4.md, "How the apps use it"). Every star is placed that can be:
  - by its corrected parallax, parallax - tentative_parallax_bias (ESA's zero-point), where
    that is at least `min_parallax_over_error` times parallax_error and ESA doesn't flag the
    astrometry as unreliable: at 1000 / it;
  - else by GSP-Phot's distance (distance_gspphot, from the companion build), a model
    estimate from the BP/RP spectrum, parallax and photometry, with a prior. Flagged as such
    (`model_distance`), with its 16th and 84th percentiles. GSP-Phot fits every source as a
    star, so a source DSC-Combmod classes as a quasar or a galaxy (probability above 0.5)
    isn't placed by it. GSP-Phot places about 3% of
    them beyond 20 kpc, out to its 100 kpc limit, which the octree can leave out
    (gaia_octree.py, `max_distance_pc`).
Each kept row gets `distance`, `distance_lower` and `distance_upper` in pc (for a parallax,
1000 / (parallax +- error)) and `model_distance`. A `max_distance_pc` drops what lies beyond
it, by whichever distance placed the star; a star whose parallax is good enough but too
small is not then placed by its model distance.

Only the slice's columns are read, with the builder's concurrent ranged GETs
(gaia_tiles._read_columns). Each tile becomes one Parquet file under `<out>/shards/`, written
whole or not at all, so rerunning the same command resumes. Each shard also records counts of
every row of its tile by parallax and parallax over error (DR4's corrected), whatever the cut,
and summary.json adds them up: how many stars a 3D map could place under any other cut.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from . import gaia_dr4
from .config import Config, ingest_version
from .gaia_tiles import DR3_SOURCES, OUTPUT_ROOT, Tile, _read_columns
from .rawstore import R2RawStore
from .releases import IngestError

log = logging.getLogger(__name__)

SLICE_COLUMNS = [
    "source_id", "ra", "dec", "parallax", "parallax_error", "pmra", "pmdec",
    "phot_g_mean_mag", "phot_bp_mean_mag", "phot_rp_mean_mag", "ruwe",
]
DR4_COLUMNS = [
    "source_id", "dr3_source_id", "ra", "dec", "parallax", "parallax_error",
    "tentative_parallax_bias", "pmra", "pmdec", "phot_g_mean_mag", "phot_bp_mean_mag",
    "phot_rp_mean_mag", "ruwe", "unreliable_astrometry", "unreliable_g_photometry",
]
DR4_COMPANION_COLUMNS = [
    "distance_gspphot", "distance_gspphot_lower", "distance_gspphot_upper", "ag_gspphot",
    "ebpminrp_gspphot", "classprob_dsc_combmod_quasar", "classprob_dsc_combmod_galaxy",
]
# Above this, DSC-Combmod classes a source as a quasar or a galaxy (gaia-objects.ts).
CLASS_PROBABILITY_MIN = 0.5


@dataclass(frozen=True)
class Release:
    """A Gaia subset on R2 that a slice can be cut from."""
    catalog: str
    root: str
    default_build: str
    sources: int
    columns: list[str]
    companion_root: str | None = None
    companion_columns: tuple[str, ...] = ()


RELEASES = {
    "dr3": Release("gaia-dr3", OUTPUT_ROOT, "v2", DR3_SOURCES, SLICE_COLUMNS),
    "dr4": Release("gaia-dr4", gaia_dr4.CORE_ROOT, "v1", gaia_dr4.DR4_SOURCES, DR4_COLUMNS,
                   gaia_dr4.COMPANION_ROOT, tuple(DR4_COMPANION_COLUMNS)),
}

# The counts' bins. Parallax in mas, so 1 / parallax is kpc: below 0, then out to 10 kpc,
# 5, 2, 1, 500 pc, 200, 100 and within 100 pc. A row without a parallax (a 2-parameter
# solution) is counted apart.
PARALLAX_EDGES = [0.0, 0.1, 0.2, 0.5, 1.0, 2.0, 5.0, 10.0]
POE_EDGES = [1.0, 2.0, 3.0, 5.0, 10.0, 20.0, 50.0]
# DR4's kept stars by distance, pc, for each way of placing them.
DISTANCE_EDGES = [100.0, 200.0, 500.0, 1000.0, 2000.0, 5000.0, 10000.0, 20000.0]

FETCH_ATTEMPTS = 4
STATS_KEY = b"arcosmos.slice"
SHARD_COMPRESSION = "zstd"


def _bin_labels(edges: list[float], unit: str) -> list[str]:
    labels = [f"< {edges[0]:g}{unit}"]
    labels += [f"{lo:g}-{hi:g}{unit}" for lo, hi in zip(edges, edges[1:])]
    return labels + [f">= {edges[-1]:g}{unit}"]


def _counts(parallax: np.ndarray, poe: np.ndarray) -> list[list[int]]:
    """Rows with a parallax, by parallax bin (rows) and parallax-over-error bin (columns)."""
    p = np.searchsorted(PARALLAX_EDGES, parallax, side="right")
    q = np.searchsorted(POE_EDGES, poe, side="right")
    width = len(POE_EDGES) + 1
    flat = np.bincount(p * width + q, minlength=(len(PARALLAX_EDGES) + 1) * width)
    return flat.reshape(len(PARALLAX_EDGES) + 1, width).tolist()


def _cut(release: str, max_distance_pc: float | None, min_poe: float) -> dict[str, Any]:
    cut: dict[str, Any] = {
        "max_distance_pc": max_distance_pc,
        "min_parallax_mas": None if max_distance_pc is None else 1000.0 / max_distance_pc,
        "min_parallax_over_error": min_poe,
        "parallax_zero_point": None,
    }
    if release == "dr4":
        cut["parallax_zero_point"] = "tentative_parallax_bias"
        cut["model_distance"] = "distance_gspphot"
    return cut


def _numbers(column: pa.ChunkedArray | pa.Array) -> np.ndarray:
    """A numeric column as float64, NaN where null."""
    return pc.cast(column, pa.float64()).to_numpy(zero_copy_only=False)


def _flags(column: pa.ChunkedArray | pa.Array) -> np.ndarray:
    """A boolean column as numpy, false where null."""
    return pc.fill_null(column, False).to_numpy(zero_copy_only=False).astype(bool)


def _slice_tile(table: pa.Table, cut: dict[str, Any]) -> tuple[pa.Table, dict[str, Any]]:
    """A DR3 tile's kept rows, and its counts."""
    parallax = table["parallax"]
    measured = pc.is_valid(parallax)
    with_parallax = table.filter(measured)
    plx = with_parallax["parallax"].to_numpy()
    err = with_parallax["parallax_error"].to_numpy().astype(np.float64)
    poe = plx / err
    keep = poe >= cut["min_parallax_over_error"]
    if cut["min_parallax_mas"] is not None:
        keep &= plx >= cut["min_parallax_mas"]
    kept = with_parallax.filter(pa.array(keep))
    ruwe = kept["ruwe"].to_numpy()
    stats = {
        "rows": table.num_rows,
        "without_parallax": table.num_rows - with_parallax.num_rows,
        "counts": _counts(plx, poe),
        "kept": kept.num_rows,
        "kept_ruwe_over_1_4": int(np.count_nonzero(ruwe > 1.4)),
        "kept_without_bp_rp": int(pc.sum(pc.or_(pc.is_null(kept["phot_bp_mean_mag"]),
                                                pc.is_null(kept["phot_rp_mean_mag"])))
                                  .as_py() or 0),
    }
    return kept, stats


def _distance_counts(d: np.ndarray) -> list[int]:
    return np.bincount(np.searchsorted(DISTANCE_EDGES, d, side="right"),
                       minlength=len(DISTANCE_EDGES) + 1).tolist()


def _slice_dr4_tile(table: pa.Table, cut: dict[str, Any]) -> tuple[pa.Table, dict[str, Any]]:
    """A DR4 tile's placed rows (core and companion columns side by side), with their
    distances, and its counts."""
    plx = _numbers(table["parallax"])
    err = _numbers(table["parallax_error"])
    bias = _numbers(table["tentative_parallax_bias"])
    corrected = plx - bias                       # NaN without a parallax or a zero-point
    with np.errstate(divide="ignore", invalid="ignore"):
        poe = corrected / err
    # A parallax ESA flags as unreliable places nothing (about 1% of a sparse tile's
    # placeable stars, 12% of a crowded one's): GSP-Phot's distance may, weighing it less.
    unreliable = _flags(table["unreliable_astrometry"])
    good = (poe >= cut["min_parallax_over_error"]) & ~unreliable  # false where NaN
    by_parallax = good.copy()
    if cut["min_parallax_mas"] is not None:
        by_parallax &= corrected >= cut["min_parallax_mas"]
    model = _numbers(table["distance_gspphot"])
    extragalactic = ((_numbers(table["classprob_dsc_combmod_quasar"]) > CLASS_PROBABILITY_MIN)
                     | (_numbers(table["classprob_dsc_combmod_galaxy"]) > CLASS_PROBABILITY_MIN))
    by_model = ~good & (model > 0) & ~extragalactic   # false where NaN
    if cut["max_distance_pc"] is not None:
        by_model &= model <= cut["max_distance_pc"]
    keep = by_parallax | by_model

    kept = table.filter(pa.array(keep))
    p, m = by_parallax[keep], by_model[keep]
    c, e = corrected[keep], err[keep]
    with np.errstate(divide="ignore", invalid="ignore"):
        distance = np.where(p, 1000.0 / c, model[keep])
        lower = np.where(p, 1000.0 / (c + e), _numbers(kept["distance_gspphot_lower"]))
        # No upper bound where the parallax is within one error of zero (a cut below 1 sigma).
        upper = np.where(p, np.where(c > e, 1000.0 / (c - e), np.nan),
                         _numbers(kept["distance_gspphot_upper"]))
    kept = (kept.append_column("distance", pa.array(distance))
                .append_column("distance_lower", pa.array(lower, from_pandas=True))
                .append_column("distance_upper", pa.array(upper, from_pandas=True))
                .append_column("model_distance", pa.array(m)))

    measured = ~np.isnan(plx)
    with_bias = ~np.isnan(corrected)
    ruwe = _numbers(kept["ruwe"])
    stats = {
        "rows": table.num_rows,
        "without_parallax": int(np.count_nonzero(~measured)),
        "without_zero_point": int(np.count_nonzero(measured & ~with_bias)),
        "with_model_distance": int(np.count_nonzero(model > 0)),
        "model_distance_extragalactic": int(np.count_nonzero((model > 0) & extragalactic)),
        "counts": _counts(corrected[with_bias], poe[with_bias]),
        "kept": kept.num_rows,
        "kept_by_parallax": int(np.count_nonzero(p)),
        "kept_by_model_distance": int(np.count_nonzero(m)),
        "kept_by_distance": {"parallax": _distance_counts(distance[p]),
                             "model_distance": _distance_counts(distance[m])},
        "kept_ruwe_over_1_4": int(np.count_nonzero(ruwe > 1.4)),
        "kept_unreliable_astrometry": int(np.count_nonzero(
            _flags(kept["unreliable_astrometry"]))),
        "kept_unreliable_g_photometry": int(np.count_nonzero(
            _flags(kept["unreliable_g_photometry"]))),
        "kept_without_g": kept["phot_g_mean_mag"].null_count,
        "kept_without_bp_rp": int(pc.sum(pc.or_(pc.is_null(kept["phot_bp_mean_mag"]),
                                                pc.is_null(kept["phot_rp_mean_mag"])))
                                  .as_py() or 0),
    }
    return kept, stats


def _add(results: list[dict[str, Any]], key: str) -> Any:
    """A stat summed over the tiles: numbers, lists of counts, or dicts of either."""
    values = [r[key] for r in results]
    first = values[0]
    if isinstance(first, dict):
        return {k: np.sum([v[k] for v in values], axis=0).tolist() for k in first}
    if isinstance(first, list):
        return np.sum(values, axis=0).tolist()
    return sum(values)


class _Progress:
    def __init__(self, total: int):
        self.total = total
        self.done = 0
        self.fetched = 0
        self.kept = 0
        self.started = time.monotonic()
        self.lock = threading.Lock()

    def tile(self, path: str, stats: dict[str, Any], fetched: int) -> None:
        with self.lock:
            self.done += 1
            self.fetched += fetched
            self.kept += stats["kept"]
            elapsed = time.monotonic() - self.started
            left = elapsed / self.done * (self.total - self.done)
            log.info("[%d/%d] %s: %s of %s rows kept%s; %s kept in all, %.0f Mbps, "
                     "%.0f min left", self.done, self.total, path, f"{stats['kept']:,}",
                     f"{stats['rows']:,}", "" if fetched else " (already sliced)",
                     f"{self.kept:,}", self.fetched * 8 / max(elapsed, 1e-9) / 1e6, left / 60)


def _shard_path(out: Path, tile: dict[str, Any]) -> Path:
    return out / "shards" / tile["path"].removeprefix("dataset/")


def _read_shard_stats(path: Path) -> dict[str, Any] | None:
    try:
        meta = pq.read_schema(path).metadata or {}
    except (OSError, pa.ArrowInvalid):
        return None
    raw = meta.get(STATS_KEY)
    return json.loads(raw) if raw else None


def _metadata(store: R2RawStore, prefix: str, build: str) -> dict[str, Any]:
    try:
        metadata = json.loads(store.client.get_object(
            Bucket=store.bucket, Key=f"{prefix}/metadata.json")["Body"].read())
    except store.client.exceptions.NoSuchKey:
        raise IngestError(f"no published build at r2://{store.bucket}/{prefix}") from None
    if metadata.get("status") != "complete":
        log.warning("build %s is %s, not complete", build, metadata.get("status"))
    return metadata


def run(cfg: Config, *, out: Path, release: str = "dr3", build: str | None = None,
        max_distance_pc: float | None = None, min_parallax_over_error: float = 5.0,
        tiles: list[Tile] | None = None, workers: int = 8,
        connections: int = 32) -> dict[str, Any]:
    if cfg.r2 is None:
        raise IngestError("gaia-slice reads the Gaia subset on R2: set the R2 variables in "
                          "ingest/.env.")
    if release not in RELEASES:
        raise IngestError(f"no Gaia release {release!r}; one of {', '.join(RELEASES)}")
    spec = RELEASES[release]
    build = build or spec.default_build
    if (max_distance_pc is not None and max_distance_pc <= 0) or min_parallax_over_error <= 0:
        raise IngestError("the distance and the parallax over error must be positive")
    cut = _cut(release, max_distance_pc, min_parallax_over_error)
    store = R2RawStore(cfg.r2, cfg.data_dir)
    prefix = f"{spec.root}/{build}"
    metadata = _metadata(store, prefix, build)
    companion_prefix = f"{spec.companion_root}/{build}" if spec.companion_root else None
    companion_bytes: dict[str, int] = {}
    if companion_prefix:
        companion = _metadata(store, companion_prefix, build)
        companion_bytes = {t["path"]: t["bytes"] for t in companion["tiles"]}
        rows = {t["path"]: t["rows"] for t in companion["tiles"]}
        if rows != {t["path"]: t["rows"] for t in metadata["tiles"]}:
            raise IngestError(f"r2://{store.bucket}/{companion_prefix} isn't aligned with "
                              f"{prefix}: their tiles' rows differ")

    selected = metadata["tiles"]
    if tiles:
        wanted = {t.relative_path for t in tiles}
        selected = [t for t in selected if t["path"] in wanted]
        missing = wanted - {t["path"] for t in selected}
        if missing:
            raise IngestError(f"not in build {build}: {', '.join(sorted(missing))}")

    out.mkdir(parents=True, exist_ok=True)
    settings = {"release": release, "build": build, "cut": cut,
                "columns": spec.columns + list(spec.companion_columns)}
    settings_path = out / "settings.json"
    if settings_path.exists():
        if json.loads(settings_path.read_text()) != settings:
            raise IngestError(f"{out} holds a slice made with other settings "
                              f"({settings_path}); use another directory")
    else:
        settings_path.write_text(json.dumps(settings, indent=2))

    log.info("slicing %d tiles of r2://%s/%s into %s: %s", len(selected), store.bucket,
             prefix, out, json.dumps(cut))
    progress = _Progress(len(selected))
    fetch_pool = ThreadPoolExecutor(connections, thread_name_prefix="slice-fetch")

    def fetcher(key: str):
        def fetch(start: int, end: int) -> bytes:
            # boto3 retries a failed request, but not a body that breaks while streaming (a
            # reset or a read timeout), which a full read of the build meets a few times.
            for attempt in range(FETCH_ATTEMPTS):
                try:
                    body = store.client.get_object(
                        Bucket=store.bucket, Key=key,
                        Range=f"bytes={start}-{end - 1}")["Body"].read()
                    break
                except Exception as exc:  # noqa: BLE001 - retried, then raised
                    if attempt == FETCH_ATTEMPTS - 1:
                        raise
                    log.warning("%s: %s; retrying", key, exc)
                    time.sleep(2 ** attempt)
            if len(body) != end - start:
                raise IngestError(f"{key}: asked for {end - start} bytes at {start}, "
                                  f"got {len(body)}")
            return body
        return fetch

    def read(key: str, size: int, columns: list[str], rows: int) -> tuple[pa.Table, int]:
        table, footer_rows, fetched = _read_columns(fetcher(key), fetch_pool, size, columns,
                                                    key)
        if table.num_rows != footer_rows or table.num_rows != rows:
            raise IngestError(f"{key}: read {table.num_rows} rows, footer says {footer_rows}, "
                              f"the build's metadata {rows}")
        return table, fetched

    def one(tile: dict[str, Any]) -> dict[str, Any]:
        path = _shard_path(out, tile)
        done = _read_shard_stats(path)
        if done is not None and done["rows"] == tile["rows"]:
            progress.tile(tile["path"], done, 0)
            return done
        table, fetched = read(f"{prefix}/{tile['path']}", tile["bytes"], spec.columns,
                              tile["rows"])
        if companion_prefix:
            extra, more = read(f"{companion_prefix}/{tile['path']}",
                               companion_bytes[tile["path"]], list(spec.companion_columns),
                               tile["rows"])
            fetched += more
            for name in extra.column_names:
                table = table.append_column(name, extra[name])
            kept, stats = _slice_dr4_tile(table, cut)
        else:
            kept, stats = _slice_tile(table, cut)
        kept = kept.replace_schema_metadata(
            (kept.schema.metadata or {}) | {STATS_KEY: json.dumps(stats).encode()})
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = path.with_suffix(".partial")
        pq.write_table(kept, partial, compression=SHARD_COMPRESSION)
        os.replace(partial, path)
        progress.tile(tile["path"], stats, fetched)
        return stats

    started = datetime.now(UTC)
    results: list[dict[str, Any]] = []
    failed: list[str] = []
    try:
        with ThreadPoolExecutor(workers, thread_name_prefix="slice-tile") as pool:
            futures = {pool.submit(one, tile): tile["path"] for tile in selected}
            for future in as_completed(futures):
                try:
                    results.append(future.result())
                except Exception as exc:  # noqa: BLE001 - logged, and the run fails below
                    failed.append(futures[future])
                    log.error("%s failed: %s", futures[future], exc)
    finally:
        fetch_pool.shutdown(cancel_futures=True)
    if failed:
        raise IngestError(f"{len(failed)} tiles failed; run the same command again to resume")

    rows = sum(r["rows"] for r in results)
    complete = tiles is None
    if complete and rows != spec.sources:
        raise IngestError(f"read {rows:,} rows, but {spec.catalog} has {spec.sources:,}")
    totals = {key: _add(results, key) for key in results[0]
              if key not in ("rows", "counts")} if results else {}
    summary = {
        "catalog": spec.catalog,
        "source": f"r2://{store.bucket}/{prefix}",
        **({"companion": f"r2://{store.bucket}/{companion_prefix}"} if companion_prefix else {}),
        **settings,
        "complete": complete,
        "tiles": len(results),
        "rows": rows,
        **totals,
        "counts": {
            "rows": "parallax, mas" + (" (corrected)" if companion_prefix else ""),
            "columns": "parallax over error",
            "parallax_bins": _bin_labels(PARALLAX_EDGES, " mas"),
            "poe_bins": _bin_labels(POE_EDGES, ""),
            "values": _add(results, "counts") if results else [],
        },
        **({"distance_bins": _bin_labels(DISTANCE_EDGES, " pc")} if companion_prefix else {}),
        "started_at": started.isoformat(),
        "finished_at": datetime.now(UTC).isoformat(),
        "ingest_version": ingest_version(),
    }
    (out / "summary.json").write_text(json.dumps(summary, indent=2))
    return {k: v for k, v in summary.items() if k != "counts"} | {
        "minutes": round((datetime.now(UTC) - started).total_seconds() / 60, 1),
        "shards_gb": round(sum(f.stat().st_size for f in (out / "shards").rglob("*.parquet"))
                           / 1e9, 2),
    }
