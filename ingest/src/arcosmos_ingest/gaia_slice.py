"""A slice of the Gaia DR3 subset on local disk: the stars a 3D map can place, out to a distance.

The Gaia app (frontend/src/components/apps/gaia/) is being built to draw the whole catalog,
streamed as level-of-detail nodes. Its renderer is developed against local files first, cut
from a published build of the subset on R2 (gaia_tiles.py) by this job.

A star is kept when its parallax puts it within `max_distance_pc` (parallax >= 1000 /
max_distance_pc, in mas) and the parallax is measured well enough to place it in 3D
(parallax / parallax_error >= `min_parallax_over_error`). A star with a noisier parallax
would be drawn somewhere along its line of sight that its measurement doesn't support. No
zero-point correction is applied to the parallaxes (Lindegren et al. 2021: about -0.02 mas).

Only the slice's columns are read, with the builder's concurrent ranged GETs
(gaia_tiles._read_columns). Each tile becomes one Parquet file under `<out>/shards/`, written
whole or not at all, so rerunning the same command resumes. Each shard also records counts of
every row of its tile by parallax and parallax over error, whatever the cut, and summary.json
adds them up: how many stars a 3D map could place under any other cut, for the whole catalog.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from .config import Config, ingest_version
from .gaia_tiles import DR3_SOURCES, OUTPUT_ROOT, Tile, _read_columns
from .rawstore import R2RawStore
from .releases import IngestError

log = logging.getLogger(__name__)

SLICE_COLUMNS = [
    "source_id", "ra", "dec", "parallax", "parallax_error", "pmra", "pmdec",
    "phot_g_mean_mag", "phot_bp_mean_mag", "phot_rp_mean_mag", "ruwe",
]

# The counts' bins. Parallax in mas, so 1 / parallax is kpc: below 0, then out to 10 kpc,
# 5, 2, 1, 500 pc, 200, 100 and within 100 pc. A row without a parallax (a 2-parameter
# solution) is counted apart.
PARALLAX_EDGES = [0.0, 0.1, 0.2, 0.5, 1.0, 2.0, 5.0, 10.0]
POE_EDGES = [1.0, 2.0, 3.0, 5.0, 10.0, 20.0, 50.0]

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


def _cut(max_distance_pc: float, min_poe: float) -> dict[str, Any]:
    return {"max_distance_pc": max_distance_pc, "min_parallax_mas": 1000.0 / max_distance_pc,
            "min_parallax_over_error": min_poe, "parallax_zero_point": None}


def _slice_tile(table: pa.Table, cut: dict[str, Any]) -> tuple[pa.Table, dict[str, Any]]:
    """The tile's kept rows, and its counts."""
    parallax = table["parallax"]
    measured = pc.is_valid(parallax)
    with_parallax = table.filter(measured)
    plx = with_parallax["parallax"].to_numpy()
    err = with_parallax["parallax_error"].to_numpy().astype(np.float64)
    poe = plx / err
    keep = (plx >= cut["min_parallax_mas"]) & (poe >= cut["min_parallax_over_error"])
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


def run(cfg: Config, *, out: Path, build: str = "v2", max_distance_pc: float = 1000.0,
        min_parallax_over_error: float = 5.0, tiles: list[Tile] | None = None,
        workers: int = 8, connections: int = 32) -> dict[str, Any]:
    if cfg.r2 is None:
        raise IngestError("gaia-slice reads the Gaia subset on R2: set the R2 variables in "
                          "ingest/.env.")
    if max_distance_pc <= 0 or min_parallax_over_error < 0:
        raise IngestError("the distance must be positive and the parallax over error at least 0")
    cut = _cut(max_distance_pc, min_parallax_over_error)
    store = R2RawStore(cfg.r2, cfg.data_dir)
    prefix = f"{OUTPUT_ROOT}/{build}"
    try:
        metadata = json.loads(store.client.get_object(
            Bucket=store.bucket, Key=f"{prefix}/metadata.json")["Body"].read())
    except store.client.exceptions.NoSuchKey:
        raise IngestError(f"no published build at r2://{store.bucket}/{prefix}") from None
    if metadata.get("status") != "complete":
        log.warning("build %s is %s, not complete", build, metadata.get("status"))

    selected = metadata["tiles"]
    if tiles:
        wanted = {t.relative_path for t in tiles}
        selected = [t for t in selected if t["path"] in wanted]
        missing = wanted - {t["path"] for t in selected}
        if missing:
            raise IngestError(f"not in build {build}: {', '.join(sorted(missing))}")

    out.mkdir(parents=True, exist_ok=True)
    settings = {"build": build, "cut": cut, "columns": SLICE_COLUMNS}
    settings_path = out / "settings.json"
    if settings_path.exists():
        if json.loads(settings_path.read_text()) != settings:
            raise IngestError(f"{out} holds a slice made with other settings "
                              f"({settings_path}); use another directory")
    else:
        settings_path.write_text(json.dumps(settings, indent=2))

    log.info("slicing %d tiles of r2://%s/%s into %s: parallax >= %g mas, parallax over "
             "error >= %g", len(selected), store.bucket, prefix, out, cut["min_parallax_mas"],
             min_parallax_over_error)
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

    def one(tile: dict[str, Any]) -> dict[str, Any]:
        path = _shard_path(out, tile)
        done = _read_shard_stats(path)
        if done is not None and done["rows"] == tile["rows"]:
            progress.tile(tile["path"], done, 0)
            return done
        key = f"{prefix}/{tile['path']}"
        table, footer_rows, fetched = _read_columns(
            fetcher(key), fetch_pool, tile["bytes"], SLICE_COLUMNS, key)
        if table.num_rows != footer_rows or table.num_rows != tile["rows"]:
            raise IngestError(f"{key}: read {table.num_rows} rows, footer says {footer_rows}, "
                              f"the build's metadata {tile['rows']}")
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
    counts = np.sum([r["counts"] for r in results], axis=0).tolist()
    complete = tiles is None
    if complete and rows != DR3_SOURCES:
        raise IngestError(f"read {rows:,} rows, but DR3 has {DR3_SOURCES:,}")
    summary = {
        "catalog": "gaia-dr3",
        "source": f"r2://{store.bucket}/{prefix}",
        **settings,
        "complete": complete,
        "tiles": len(results),
        "rows": rows,
        "without_parallax": sum(r["without_parallax"] for r in results),
        "kept": sum(r["kept"] for r in results),
        "kept_ruwe_over_1_4": sum(r["kept_ruwe_over_1_4"] for r in results),
        "kept_without_bp_rp": sum(r["kept_without_bp_rp"] for r in results),
        "counts": {
            "rows": "parallax, mas",
            "columns": "parallax over error",
            "parallax_bins": _bin_labels(PARALLAX_EDGES, " mas"),
            "poe_bins": _bin_labels(POE_EDGES, ""),
            "values": counts,
        },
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
