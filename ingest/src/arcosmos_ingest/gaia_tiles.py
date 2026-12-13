"""The Gaia DR3 subset on R2: every source, 33 columns, as HATS Parquet tiles.

Reads the public HATS copy of Gaia DR3 gaia_source (built by LINCC Frameworks, on AWS
Open Data at s3://stpubdata/gaia/gaia_dr3/public/hats/gaia), keeps the subset columns,
sorts each tile's rows by position (_healpix_29) so each row group's statistics bound its
patch of sky, and writes 25,000-row groups with Snappy (ARCHITECTURE_PROPOSAL.md section
7.2). HATS partitioning (Norder/Dir/Npix) is kept, so a reader finds tiles from
coordinates with HEALPix arithmetic and the partition list.

Only the kept columns are downloaded, about 300 GB of the source's 765 GB. Their column
chunks are fetched with concurrent ranged GETs through boto3 into an in-memory copy of
the file, and pyarrow decodes them from there. (pyarrow's own S3 client managed about
110 Mbps on Windows, an eighth of what boto3 gets on the same link.) Each tile is written
locally, read back and compared with its source rows, uploaded, and deleted, so neither
the source nor the output accumulates on disk. Encoding is lossless: floating-point
columns use BYTE_STREAM_SPLIT, the sorted integer columns DELTA_BINARY_PACKED.

Output, under catalogs/gaia/dr3/<build>/:
  dataset/Norder=k/Dir=d/Npix=p.parquet   one per source partition
  partition_info.csv                      every partition of the source catalog
  metadata.json                           columns and units, provenance, checksums, tiles

partition_info.csv and metadata.json are written last, once every tile is in place and
the row count matches the source. The Worker refuses a build without them, so a build
appears all at once, and a build that has them is never written to again.

Rerunning a build resumes it: each uploaded tile carries its source file's ETag and the
layout's fingerprint in its R2 metadata, and tiles that already match are skipped. A new
build can also reuse an earlier one's tiles (`reuse`): a tile made from the same source
file with the same layout is copied inside R2, once its source_id and _healpix_29 columns
pass the checks a converted tile passes.

The source copy has two known faults, found by checking build v1 against ESA:
  - It holds every row of ESA's GaiaSource_029489-029738.csv.gz three times: 511,038
    sources, 1,022,076 extra rows. A tile keeps one row per source_id, after checking the
    copies are identical, so a build holds DR3's 1,811,709,771 sources.
  - Its doubles (ra, dec, parallax, pmra, pmdec) were rounded when it was imported. About
    one in five differs from ESA's in the last digits, at most about 0.002% of its own
    error in a 2,800-row sample. The other columns match ESA exactly. They are kept as the
    copy holds them.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import logging
import re
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Callable

import boto3
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
from botocore import UNSIGNED
from botocore.config import Config as BotoConfig

from .config import Config, ingest_version
from .downloads import sha256_file
from .rawstore import R2RawStore, open_raw_store
from .releases import IngestError

log = logging.getLogger(__name__)

SOURCE_BUCKET = "stpubdata"
SOURCE_ROOT = "gaia/gaia_dr3/public/hats/gaia"
SOURCE_ROWS = 1_812_731_847          # hats_nrows of the source catalog, duplicates included
DR3_SOURCES = 1_811_709_771          # gaia_source as ESA publishes it: what a build holds
HEALPIX_INDEX_ORDER = 29             # _healpix_29: nested index at order 29
INDEX_COLUMN = "_healpix_29"
OUTPUT_ROOT = "catalogs/gaia/dr3"
BUILD_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")

# Chosen by the November 2026 benchmark (ARCHITECTURE_PROPOSAL.md section 7.2): Snappy
# files are 10% larger than ZSTD's but cost a Worker far less CPU to read.
ROW_GROUP_ROWS = 25_000
CODEC = "snappy"
SORTED_INTEGER_COLUMNS = ("source_id", INDEX_COLUMN)

# Ranged reads of the source. Column chunks closer than FETCH_GAP are fetched as one range
# (the gap included), and ranges are split at FETCH_PART so a tile arrives over many
# connections at once. The first read of a file is its last FOOTER_TAIL bytes.
FETCH_GAP = 1 << 20
FETCH_PART = 16 << 20
FOOTER_TAIL = 1 << 20

# (column, unit, description). Types are kept exactly as Gaia DR3 publishes them.
COLUMNS: list[tuple[str, str | None, str]] = [
    ("source_id", None, "Gaia DR3 source identifier"),
    ("ra", "deg", "Right ascension (ICRS) at epoch J2016.0"),
    ("dec", "deg", "Declination (ICRS) at epoch J2016.0"),
    ("ra_error", "mas", "Standard error of ra, times cos(dec)"),
    ("dec_error", "mas", "Standard error of dec"),
    ("parallax", "mas", "Parallax"),
    ("parallax_error", "mas", "Standard error of parallax"),
    ("pmra", "mas/yr", "Proper motion in right ascension, times cos(dec)"),
    ("pmra_error", "mas/yr", "Standard error of pmra"),
    ("pmdec", "mas/yr", "Proper motion in declination"),
    ("pmdec_error", "mas/yr", "Standard error of pmdec"),
    ("phot_g_mean_mag", "mag", "G-band mean magnitude"),
    ("phot_g_mean_flux_over_error", None,
     "G-band mean flux divided by its error; the magnitude's random error is 1.0857 / this"),
    ("phot_bp_mean_mag", "mag", "Integrated BP mean magnitude"),
    ("phot_bp_mean_flux_over_error", None,
     "BP mean flux divided by its error; the magnitude's random error is 1.0857 / this"),
    ("phot_rp_mean_mag", "mag", "Integrated RP mean magnitude"),
    ("phot_rp_mean_flux_over_error", None,
     "RP mean flux divided by its error; the magnitude's random error is 1.0857 / this"),
    ("radial_velocity", "km/s",
     "Barycentric radial velocity, where measured (about 34 million sources)"),
    ("radial_velocity_error", "km/s", "Uncertainty of radial_velocity"),
    ("grvs_mag", "mag",
     "RVS magnitude, where a radial velocity is measured; sets the DR3 radial velocity "
     "correction for faint stars (grvs_mag >= 11)"),
    ("ruwe", None, "Renormalised unit weight error (astrometric quality)"),
    ("astrometric_params_solved", None,
     "Parameters solved: 3 = position only, 31 = 5-parameter, 95 = 6-parameter"),
    ("ra_dec_corr", None, "Correlation between ra and dec"),
    ("ra_parallax_corr", None, "Correlation between ra and parallax"),
    ("ra_pmra_corr", None, "Correlation between ra and pmra"),
    ("ra_pmdec_corr", None, "Correlation between ra and pmdec"),
    ("dec_parallax_corr", None, "Correlation between dec and parallax"),
    ("dec_pmra_corr", None, "Correlation between dec and pmra"),
    ("dec_pmdec_corr", None, "Correlation between dec and pmdec"),
    ("parallax_pmra_corr", None, "Correlation between parallax and pmra"),
    ("parallax_pmdec_corr", None, "Correlation between parallax and pmdec"),
    ("pmra_pmdec_corr", None, "Correlation between pmra and pmdec"),
    (INDEX_COLUMN, None, "HEALPix nested index of (ra, dec) at order 29; rows are sorted by it"),
]
COLUMN_NAMES = [c for c, _, _ in COLUMNS]


@dataclass(frozen=True)
class Tile:
    order: int
    npix: int

    @property
    def relative_path(self) -> str:
        return (f"dataset/Norder={self.order}/Dir={self.npix // 10_000 * 10_000}/"
                f"Npix={self.npix}.parquet")


def layout() -> dict[str, Any]:
    """Everything a tile's bytes depend on besides its source file."""
    return {"columns": COLUMN_NAMES, "row_group_rows": ROW_GROUP_ROWS, "compression": CODEC,
            "sort": INDEX_COLUMN}


def fingerprint() -> str:
    return hashlib.sha256(json.dumps(layout(), sort_keys=True).encode()).hexdigest()[:16]


def write_options(schema: pa.Schema) -> dict[str, Any]:
    encodings = {f.name: "BYTE_STREAM_SPLIT" for f in schema if pa.types.is_floating(f.type)}
    encodings |= {name: "DELTA_BINARY_PACKED" for name in SORTED_INTEGER_COLUMNS}
    return {
        "row_group_size": ROW_GROUP_ROWS,
        "compression": CODEC,
        "use_dictionary": False,
        "column_encoding": encodings,
        "write_statistics": True,
    }


class Source:
    """The public HATS copy of Gaia DR3, read with concurrent unsigned ranged GETs."""

    def __init__(self, connections: int):
        # The pool's threads fetch ranges; the tile workers' own HEAD requests need room too.
        self.client = boto3.client("s3", region_name="us-east-1", config=BotoConfig(
            signature_version=UNSIGNED, max_pool_connections=connections + 32,
            retries={"max_attempts": 10, "mode": "standard"}))
        self.pool = ThreadPoolExecutor(connections, thread_name_prefix="gaia-fetch")

    def close(self) -> None:
        self.pool.shutdown(cancel_futures=True)

    def object(self, name: str) -> bytes:
        return self.client.get_object(Bucket=SOURCE_BUCKET,
                                      Key=f"{SOURCE_ROOT}/{name}")["Body"].read()

    def describe(self, tile: Tile) -> dict[str, Any]:
        head = self.client.head_object(Bucket=SOURCE_BUCKET,
                                       Key=f"{SOURCE_ROOT}/{tile.relative_path}")
        return {
            "path": tile.relative_path,
            "bytes": head["ContentLength"],
            "etag": head["ETag"].strip('"'),
            "last_modified": head["LastModified"].isoformat(),
        }

    def _get(self, key: str, etag: str, start: int, end: int) -> bytes:
        """Bytes [start, end) of the file, refused if it no longer has this ETag."""
        body = self.client.get_object(Bucket=SOURCE_BUCKET, Key=key, IfMatch=etag,
                                      Range=f"bytes={start}-{end - 1}")["Body"].read()
        if len(body) != end - start:
            raise IngestError(f"{key}: asked for {end - start} bytes at {start}, "
                              f"got {len(body)}")
        return body

    def read(self, tile: Tile, source: dict[str, Any]) -> tuple[pa.Table, int, int]:
        """The tile's rows in the subset columns, the rows its footer declares, and the
        bytes downloaded."""
        key = f"{SOURCE_ROOT}/{tile.relative_path}"
        return _read_columns(lambda start, end: self._get(key, source["etag"], start, end),
                             self.pool, source["bytes"], COLUMN_NAMES, key)


def _read_columns(fetch: Callable[[int, int], bytes], pool: ThreadPoolExecutor, size: int,
                  columns: list[str], where: str,
                  row_groups: Callable[[pq.FileMetaData], list[int]] | None = None,
                  ) -> tuple[pa.Table, int, int]:
    """Some columns of a remote Parquet file of `size` bytes, read with `fetch(start, end)`:
    the table, the rows its footer declares, and the bytes fetched.

    The file is rebuilt in memory at its full size, but only the footer, the leading magic
    number and those columns' chunks are fetched, the chunks concurrently on `pool`.
    pyarrow reads nothing else, so the zeros in between are never decoded.

    `row_groups`, given the footer, chooses the row groups to read, in order; by default,
    all of them. The table then holds only those groups' rows.
    """
    buf = bytearray(size)
    tail = max(0, size - FOOTER_TAIL)
    buf[tail:] = fetch(tail, size)
    fetched = size - tail
    if bytes(buf[-4:]) != b"PAR1":
        raise IngestError(f"{where} doesn't end like a Parquet file")
    footer = size - 8 - int.from_bytes(buf[-8:-4], "little")
    if footer < tail:
        buf[footer:tail] = fetch(footer, tail)
        fetched += tail - footer
    metadata = pq.read_metadata(pa.BufferReader(pa.py_buffer(buf)))

    wanted = set(columns)
    groups = (list(range(metadata.num_row_groups)) if row_groups is None
              else row_groups(metadata))
    spans = [(0, 4)]
    for g in groups:
        group = metadata.row_group(g)
        for c in range(group.num_columns):
            chunk = group.column(c)
            if chunk.path_in_schema not in wanted:
                continue
            start = chunk.data_page_offset
            if chunk.has_dictionary_page and chunk.dictionary_page_offset is not None:
                start = min(start, chunk.dictionary_page_offset)
            spans.append((start, start + chunk.total_compressed_size))
    requests = [(s, min(s + FETCH_PART, end))
                for start, end in _merge(spans, FETCH_GAP)
                for s in range(start, end, FETCH_PART)]
    futures = [(start, pool.submit(fetch, start, end)) for start, end in requests]
    for start, future in futures:
        data = future.result()
        buf[start:start + len(data)] = data
        fetched += len(data)

    parquet = pq.ParquetFile(pa.BufferReader(pa.py_buffer(buf)))
    table = (parquet.read(columns=columns) if row_groups is None
             else parquet.read_row_groups(groups, columns=columns))
    return table.select(columns), metadata.num_rows, fetched


def _merge(spans: list[tuple[int, int]], gap: int) -> list[tuple[int, int]]:
    merged: list[list[int]] = []
    for start, end in sorted(spans):
        if merged and start - merged[-1][1] < gap:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return [(start, end) for start, end in merged]


def _output_schema(common_metadata: bytes) -> pa.Schema:
    """Source types for our columns, with each field's unit and description attached."""
    source = pq.read_schema(pa.BufferReader(common_metadata))
    fields = []
    for name, unit, description in COLUMNS:
        meta = {"description": description} | ({"unit": unit} if unit else {})
        fields.append(source.field(name).with_metadata(meta))
    return pa.schema(fields, metadata={"catalog": "gaia-dr3", "epoch": "2016.0"})


def _validate(table: pa.Table, tile: Tile, expected_rows: int) -> None:
    where = tile.relative_path
    if table.num_rows != expected_rows:
        raise IngestError(f"{where}: read {table.num_rows} rows, footer says {expected_rows}")
    if table["source_id"].null_count:
        raise IngestError(f"{where}: {table['source_id'].null_count} rows without source_id")
    # Every row must lie in its tile: its order-29 index, shifted down to the tile's
    # order, is the tile's pixel number.
    shift = 2 * (HEALPIX_INDEX_ORDER - tile.order)
    if not pc.all(pc.equal(pc.shift_right(table[INDEX_COLUMN], shift), tile.npix)).as_py():
        raise IngestError(f"{where}: rows whose position is outside the tile")


def _drop_duplicates(table: pa.Table, where: str) -> tuple[pa.Table, int]:
    """One row per source_id, and the number of rows dropped.

    Each source keeps its first row. Any other row of it must be identical, or the tile is
    refused: a source with two different sets of values isn't a copy to discard. Rows
    otherwise keep their order, so a tile without duplicates comes out exactly as before.
    """
    ids = table["source_id"].to_numpy()
    _, first, inverse = np.unique(ids, return_index=True, return_inverse=True)
    if len(first) == len(ids):
        return table, 0
    first_of_row = first[inverse]
    repeats = np.flatnonzero(first_of_row != np.arange(len(ids)))
    if not table.take(repeats).equals(table.take(first_of_row[repeats])):
        raise IngestError(f"{where}: rows repeat a source_id with different values")
    return table.take(np.sort(first)), len(repeats)


@dataclass
class _Job:
    source: Source
    store: R2RawStore
    schema: pa.Schema
    prefix: str
    workdir: Path
    fingerprint: str
    reuse: str | None = None


def _record(tile: Tile, head: dict[str, Any], source: dict[str, Any]) -> dict[str, Any]:
    """A tile's record and its source's, from the tile's R2 metadata."""
    meta = head["Metadata"]
    dropped = int(meta.get("duplicates-dropped", "0"))
    record = {"path": tile.relative_path, "rows": int(meta["rows"]),
              "row_groups": int(meta["row-groups"]), "bytes": head["ContentLength"],
              "footer_bytes": int(meta["footer-bytes"]), "sha256": meta["sha256"]}
    if dropped:
        record["duplicates_dropped"] = dropped
    return {"tile": record, "source": source | {"rows": record["rows"] + dropped},
            "copied_from": meta.get("copied-from")}


def _reuse(job: _Job, tile: Tile, source: dict[str, Any]) -> dict[str, Any] | None:
    """Copy the tile from the earlier build `job.reuse` inside R2, if that build made it
    from this source file with this layout and it passes the checks a converted tile
    passes. None if it can't be reused."""
    earlier_key = f"{OUTPUT_ROOT}/{job.reuse}/{tile.relative_path}"
    earlier = job.store.head(earlier_key)
    meta = (earlier or {}).get("Metadata", {})
    if meta.get("source-etag") != source["etag"] or meta.get("layout") != job.fingerprint:
        return None

    def fetch(start: int, end: int) -> bytes:
        body = job.store.client.get_object(
            Bucket=job.store.bucket, Key=earlier_key, IfMatch=earlier["ETag"],
            Range=f"bytes={start}-{end - 1}")["Body"].read()
        if len(body) != end - start:
            raise IngestError(f"{earlier_key}: asked for {end - start} bytes, got {len(body)}")
        return body

    columns = ["source_id", INDEX_COLUMN]
    table, rows, fetched = _read_columns(fetch, job.source.pool, earlier["ContentLength"],
                                         columns, earlier_key)
    if rows != int(meta["rows"]):
        raise IngestError(f"{earlier_key}: footer says {rows} rows, metadata {meta['rows']}")
    _validate(table, tile, rows)
    if pc.count_distinct(table["source_id"]).as_py() != rows:
        return None  # it holds a source more than once: convert it again

    key = f"{job.prefix}/{tile.relative_path}"
    job.store.client.copy_object(
        Bucket=job.store.bucket, Key=key,
        CopySource={"Bucket": job.store.bucket, "Key": earlier_key},
        CopySourceIfMatch=earlier["ETag"], MetadataDirective="REPLACE",
        ContentType=earlier["ContentType"], Metadata=meta | {"copied-from": job.reuse})
    copied = job.store.head(key)
    if (copied is None or copied["ContentLength"] != earlier["ContentLength"]
            or copied["Metadata"].get("sha256") != meta["sha256"]):
        raise IngestError(f"{key}: the copy from {earlier_key} doesn't match it")
    return _record(tile, copied, source) | {"fetched": fetched, "skipped": False,
                                            "copied": True}


def _convert(job: _Job, tile: Tile) -> dict[str, Any]:
    """Convert and upload one tile, copy it from the build being reused, or skip it if R2
    already holds it for this source file and layout. Returns the tile's record, its
    source's, and what was transferred."""
    source = job.source.describe(tile)
    key = f"{job.prefix}/{tile.relative_path}"
    existing = job.store.head(key)
    meta = (existing or {}).get("Metadata", {})
    if meta.get("source-etag") == source["etag"] and meta.get("layout") == job.fingerprint:
        return _record(tile, existing, source) | {"fetched": 0, "skipped": True,
                                                  "copied": False}
    if job.reuse and (reused := _reuse(job, tile, source)):
        return reused

    table, expected_rows, fetched = job.source.read(tile, source)
    _validate(table, tile, expected_rows)
    table, dropped = _drop_duplicates(table, tile.relative_path)
    if dropped:
        log.info("%s: dropped %d repeated rows, leaving %d sources", tile.relative_path,
                 dropped, table.num_rows)
    table = pa.Table.from_arrays(table.sort_by(INDEX_COLUMN).columns, schema=job.schema)
    out = job.workdir / tile.relative_path
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        pq.write_table(table, out, **write_options(job.schema))
        if not pq.read_table(out).equals(table):
            raise IngestError(f"{out} doesn't read back identical to its source rows")
        written = pq.read_metadata(out)
        record = {
            "path": tile.relative_path,
            "rows": written.num_rows,
            "row_groups": written.num_row_groups,
            "bytes": out.stat().st_size,
            "footer_bytes": written.serialized_size,
            "sha256": sha256_file(out),
        }
        if dropped:
            record["duplicates_dropped"] = dropped
        job.store.put(key, out, record["sha256"], compress=False, metadata={
            "source-etag": source["etag"],
            "layout": job.fingerprint,
            "rows": str(record["rows"]),
            "row-groups": str(record["row_groups"]),
            "footer-bytes": str(record["footer_bytes"]),
            "duplicates-dropped": str(dropped),
        })
    finally:
        out.unlink(missing_ok=True)
    return {"tile": record, "source": source | {"rows": expected_rows}, "fetched": fetched,
            "skipped": False, "copied": False, "copied_from": None}


class _Progress:
    def __init__(self, total: int):
        self.total = total
        self.done = 0
        self.fetched = 0
        self.written = 0
        self.started = time.monotonic()
        self.lock = threading.Lock()

    def tile(self, tile: Tile, result: dict[str, Any] | None) -> None:
        with self.lock:
            self.done += 1
            elapsed = time.monotonic() - self.started
            if result is None:
                log.info("[%d/%d] %s failed", self.done, self.total, tile.relative_path)
                return
            self.fetched += result["fetched"]
            uploaded = not (result["skipped"] or result["copied"])
            self.written += result["tile"]["bytes"] if uploaded else 0
            left = elapsed / self.done * (self.total - self.done)
            moved = ("already uploaded" if result["skipped"] else
                     f"copied, {result['fetched'] / 1e6:.0f} MB read to check it"
                     if result["copied"] else
                     f"{result['fetched'] / 1e6:.0f} MB in, "
                     f"{result['tile']['bytes'] / 1e6:.0f} MB out")
            log.info("[%d/%d] %s: %s rows, %s; %.0f Mbps in, %.0f Mbps out, %.0f min left",
                     self.done, self.total, tile.relative_path,
                     f"{result['tile']['rows']:,}", moved,
                     self.fetched * 8 / elapsed / 1e6, self.written * 8 / elapsed / 1e6, left / 60)


def build(cfg: Config, *, name: str, tiles: list[Tile] | None = None, workers: int = 8,
          reuse: str | None = None) -> dict[str, Any]:
    """Build catalogs/gaia/dr3/<name>/ from every source partition, or only `tiles`
    (published as a partial build, for testing). With `reuse`, tiles of that earlier
    build are copied rather than converted again wherever they can be (see _reuse)."""
    for build_name in (name, reuse):
        if build_name is not None and not BUILD_NAME.fullmatch(build_name):
            raise IngestError(f"Build name {build_name!r}: use lowercase letters, digits "
                              "and hyphens")
    if reuse == name:
        raise IngestError("A build can't reuse itself; rerunning it resumes it.")
    store = open_raw_store(cfg)
    if not isinstance(store, R2RawStore):
        raise IngestError("The Gaia build is written to R2. Set the R2_* variables in "
                          "ingest/.env.")
    prefix = f"{OUTPUT_ROOT}/{name}"
    if store.head(f"{prefix}/metadata.json"):
        raise IngestError(f"Build {name} is already published ({prefix}/metadata.json "
                          "exists) and is never changed. Pass a new --build.")

    source = Source(connections=max(32, workers * 4))
    try:
        partition_info = source.object("partition_info.csv")
        partitions = [Tile(int(r["Norder"]), int(r["Npix"]))
                      for r in csv.DictReader(io.StringIO(partition_info.decode()))]
        known = set(partitions)
        for tile in tiles or ():
            if tile not in known:
                raise IngestError(f"Norder={tile.order} Npix={tile.npix} isn't a partition "
                                  "of the source catalog.")
        selected = tiles or partitions
        job = _Job(source=source, store=store, prefix=prefix, fingerprint=fingerprint(),
                   schema=_output_schema(source.object("dataset/_common_metadata")),
                   workdir=cfg.data_dir / "gaia" / "dr3" / name, reuse=reuse)
        log.info("Gaia DR3 build %s: %d tiles, %d at a time, into r2://%s/%s%s", name,
                 len(selected), workers, store.bucket, prefix,
                 f", reusing build {reuse}'s tiles" if reuse else "")

        progress = _Progress(len(selected))
        results: dict[Tile, dict[str, Any]] = {}
        failed: list[Tile] = []
        with ThreadPoolExecutor(workers, thread_name_prefix="gaia-tile") as pool:
            futures = {pool.submit(_convert, job, tile): tile for tile in selected}
            for future in as_completed(futures):
                tile = futures[future]
                try:
                    results[tile] = future.result()
                except Exception:  # one tile's failure mustn't stop the rest; a rerun retries it
                    log.exception("%s failed", tile.relative_path)
                    failed.append(tile)
                progress.tile(tile, results.get(tile))
        if failed:
            raise IngestError(f"{len(failed)} of {len(selected)} tiles failed (see the log). "
                              "Run the same command again: finished tiles are skipped.")
    finally:
        source.close()

    ordered = [results[t] for t in sorted(results, key=lambda t: t.relative_path)]
    rows = sum(r["tile"]["rows"] for r in ordered)
    source_rows = sum(r["source"]["rows"] for r in ordered)
    size = sum(r["tile"]["bytes"] for r in ordered)
    complete = tiles is None
    if complete and (source_rows != SOURCE_ROWS or rows != DR3_SOURCES):
        raise IngestError(f"The build holds {rows:,} sources from {source_rows:,} source "
                          f"rows; expected {DR3_SOURCES:,} from {SOURCE_ROWS:,}. "
                          "Not publishing it.")

    metadata = {
        "catalog": "gaia-dr3",
        "release": "Gaia DR3",
        "build": name,
        "status": "complete" if complete else "partial: only the listed tiles are present",
        "epoch": 2016.0,
        "frame": "ICRS",
        "built_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "ingest_version": ingest_version(),
        "layout_fingerprint": job.fingerprint,
        "row_group_rows": ROW_GROUP_ROWS,
        "compression": CODEC,
        "column_encoding": write_options(job.schema)["column_encoding"],
        "sort": INDEX_COLUMN,
        "healpix_index_order": HEALPIX_INDEX_ORDER,
        "rows": rows,
        "bytes": size,
        "columns": [{"name": c, "unit": u, "description": d} for c, u, d in COLUMNS],
        "source": {
            "catalog": f"s3://{SOURCE_BUCKET}/{SOURCE_ROOT}",
            "description": "HATS copy of Gaia DR3 gaia_source by LINCC Frameworks, "
                           "AWS Open Data (STScI MAST)",
            "rows": source_rows,
            "duplicates_dropped": source_rows - rows,
            "notes": [
                "The copy holds every row of ESA's GaiaSource_029489-029738.csv.gz three "
                "times. Each tile keeps one row per source_id, after checking the copies "
                "are identical (duplicates_dropped).",
                "Its doubles (ra, dec, parallax, pmra, pmdec) were rounded when it was "
                "imported: about one in five differs from ESA's in the last digits, far "
                "below its uncertainty. They are kept as the copy holds them. The other "
                "columns match ESA exactly.",
            ],
            "tiles": [r["source"] for r in ordered],
        },
        "tiles": [r["tile"] for r in ordered],
    }
    copied_from = Counter(r["copied_from"] for r in ordered if r["copied_from"])
    if copied_from:
        metadata["reused_from"] = {
            "rule": "same source file and layout, and the tile passes the checks a "
                    "converted tile passes; copied inside R2",
            "tiles_by_build": dict(sorted(copied_from.items())),
        }
    # partition_info.csv, then metadata.json: the Worker opens a build only once both exist.
    job.workdir.mkdir(parents=True, exist_ok=True)
    for file_name, body in (("partition_info.csv", partition_info),
                            ("metadata.json", json.dumps(metadata, indent=1).encode())):
        path = job.workdir / file_name
        path.write_bytes(body)
        store.put(f"{prefix}/{file_name}", path, sha256_file(path), compress=False)
        path.unlink()

    converted = [r for r in ordered if not (r["skipped"] or r["copied"])]
    copied = [r for r in ordered if r["copied"]]
    return {
        "build": name,
        "uri": f"r2://{store.bucket}/{prefix}",
        "status": metadata["status"],
        "tiles": len(ordered),
        "converted": len(converted),
        "copied": len(copied),
        "skipped": sum(r["skipped"] for r in ordered),
        "rows": rows,
        "duplicates_dropped": source_rows - rows,
        "gigabytes": round(size / 1e9, 1),
        "bytes_per_row": round(size / rows, 1) if rows else None,
        "downloaded_gigabytes": round(sum(r["fetched"] for r in converted) / 1e9, 1),
        "read_to_check_copies_gigabytes": round(sum(r["fetched"] for r in copied) / 1e9, 1),
        "minutes": round((time.monotonic() - progress.started) / 60, 1),
    }
