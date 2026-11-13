"""Gaia DR3 subset tiles on R2: a prototype of the read layout for the full DR4 load.

Takes a few tiles of the public HATS copy of Gaia DR3 (built by LINCC Frameworks, on AWS
Open Data at s3://stpubdata/gaia/gaia_dr3/public/hats/gaia), keeps the subset columns,
sorts rows by position (_healpix_29) so each row group's statistics bound its patch of
sky, and writes them with a chosen number of rows per row group. HATS partitioning
(Norder/Dir/Npix) is kept, so a reader finds tiles from coordinates with HEALPix
arithmetic and a small partition list.

Encoding is lossless and about a third smaller than Parquet defaults: floating-point
columns use BYTE_STREAM_SPLIT and the sorted integer columns (_healpix_29, source_id) use
DELTA_BINARY_PACKED, under ZSTD or Snappy. Every written file is read back and compared
with the source rows before upload.

Output, one copy per variant (rows per row group and codec), under
catalogs/gaia/dr3/prototype/rg-<rows>-<codec>/:
  partition_info.csv                     every partition of the source catalog
  metadata.json                          columns and units, provenance, checksums, settings
  dataset/Norder=k/Dir=d/Npix=p.parquet
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import logging
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import boto3
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.fs as pafs
import pyarrow.parquet as pq
from botocore import UNSIGNED
from botocore.config import Config as BotoConfig

from .config import Config, ingest_version
from .downloads import sha256_file
from .rawstore import open_raw_store
from .releases import IngestError

log = logging.getLogger(__name__)

SOURCE_BUCKET = "stpubdata"
SOURCE_ROOT = "gaia/gaia_dr3/public/hats/gaia"
SOURCE_ROWS = 1_812_731_847          # hats_nrows of the source catalog
HEALPIX_INDEX_ORDER = 29             # _healpix_29: nested index at order 29
OUTPUT_PREFIX = "catalogs/gaia/dr3/prototype"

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
    ("phot_bp_mean_mag", "mag", "Integrated BP mean magnitude"),
    ("phot_rp_mean_mag", "mag", "Integrated RP mean magnitude"),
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
    ("_healpix_29", None, "HEALPix nested index of (ra, dec) at order 29; rows are sorted by it"),
]

# Test tiles chosen for contrasting star density, as (Norder, Npix).
DEFAULT_TILES: dict[str, tuple[int, int]] = {
    "Proxima Centauri, in the Galactic plane": (5, 10397),
    "Galactic centre": (5, 7207),
    "North Galactic pole, sparse": (2, 109),
    "TRAPPIST-1, high Galactic latitude": (2, 73),
}
# Chosen by the November 2026 benchmark (ARCHITECTURE_PROPOSAL.md section 7.2): Snappy
# files are 10% larger than ZSTD but cost far less Worker CPU to read. Pass --variant to
# write others for comparison.
DEFAULT_VARIANTS = ("25000:snappy",)
ZSTD_LEVEL = 6
SORTED_INTEGER_COLUMNS = ("source_id", "_healpix_29")


@dataclass(frozen=True)
class Variant:
    row_group_rows: int
    codec: str

    @classmethod
    def parse(cls, text: str) -> Variant:
        rows, _, codec = text.partition(":")
        if codec not in ("zstd", "snappy"):
            raise IngestError(f"Variant {text!r}: codec must be zstd or snappy")
        return cls(int(rows), codec)

    @property
    def name(self) -> str:
        return f"rg-{self.row_group_rows}-{self.codec}"

    def write_options(self, schema: pa.Schema) -> dict[str, Any]:
        encodings = {f.name: "BYTE_STREAM_SPLIT" for f in schema
                     if pa.types.is_floating(f.type)}
        encodings |= {name: "DELTA_BINARY_PACKED" for name in SORTED_INTEGER_COLUMNS}
        options: dict[str, Any] = {
            "row_group_size": self.row_group_rows,
            "compression": self.codec,
            "use_dictionary": False,
            "column_encoding": encodings,
            "write_statistics": True,
        }
        if self.codec == "zstd":
            options["compression_level"] = ZSTD_LEVEL
        return options


@dataclass(frozen=True)
class Tile:
    order: int
    npix: int

    @property
    def relative_path(self) -> str:
        return (f"dataset/Norder={self.order}/Dir={self.npix // 10_000 * 10_000}/"
                f"Npix={self.npix}.parquet")


def build(cfg: Config, *, tiles: list[Tile], variants: list[Variant]) -> dict[str, Any]:
    store = open_raw_store(cfg)
    s3 = pafs.S3FileSystem(anonymous=True, region="us-east-1")
    boto = boto3.client("s3", region_name="us-east-1",
                        config=BotoConfig(signature_version=UNSIGNED))
    workdir = cfg.data_dir / "gaia-prototype"
    workdir.mkdir(parents=True, exist_ok=True)

    partition_info = boto.get_object(
        Bucket=SOURCE_BUCKET, Key=f"{SOURCE_ROOT}/partition_info.csv")["Body"].read()
    partitions = {(int(r["Norder"]), int(r["Npix"]))
                  for r in csv.DictReader(io.StringIO(partition_info.decode()))}
    for tile in tiles:
        if (tile.order, tile.npix) not in partitions:
            raise IngestError(f"Norder={tile.order} Npix={tile.npix} isn't a partition of "
                              "the source catalog.")

    schema = _output_schema(s3, tiles[0])
    written_tiles: dict[Variant, list[dict[str, Any]]] = {v: [] for v in variants}
    sources = []
    for tile in tiles:
        table, source = _read_tile(s3, boto, tile)
        sources.append(source)
        table = pa.Table.from_arrays(
            table.select([c for c, _, _ in COLUMNS]).sort_by("_healpix_29").columns,
            schema=schema)
        for variant in variants:
            out = workdir / variant.name / tile.relative_path
            out.parent.mkdir(parents=True, exist_ok=True)
            pq.write_table(table, out, **variant.write_options(schema))
            if not pq.read_table(out).equals(table):
                raise IngestError(f"{out} doesn't read back identical to its source rows")
            written = _describe_output(out, tile)
            key = f"{OUTPUT_PREFIX}/{variant.name}/{tile.relative_path}"
            stored = store.put(key, out, written["sha256"], compress=False)
            written_tiles[variant].append({**written, "uri": stored.uri})
            log.info("%s %s: %.1f MB, %d row groups, footer %.0f KB", variant.name,
                     tile.relative_path, written["bytes"] / 1e6, written["row_groups"],
                     written["footer_bytes"] / 1e3)
        del table

    built_at = datetime.now(UTC).isoformat(timespec="seconds")
    summary: dict[str, Any] = {}
    for variant, variant_tiles in written_tiles.items():
        rows = sum(t["rows"] for t in variant_tiles)
        size = sum(t["bytes"] for t in variant_tiles)
        options = variant.write_options(schema)
        metadata = {
            "catalog": "gaia-dr3",
            "release": "Gaia DR3",
            "epoch": 2016.0,
            "frame": "ICRS",
            "status": "prototype: only the listed tiles are present",
            "built_at": built_at,
            "ingest_version": ingest_version(),
            "row_group_rows": variant.row_group_rows,
            "compression": variant.codec,
            "compression_level": options.get("compression_level"),
            "column_encoding": options["column_encoding"],
            "sort": "_healpix_29",
            "healpix_index_order": HEALPIX_INDEX_ORDER,
            "columns": [{"name": c, "unit": u, "description": d} for c, u, d in COLUMNS],
            "source": {
                "catalog": f"s3://{SOURCE_BUCKET}/{SOURCE_ROOT}",
                "description": "HATS copy of Gaia DR3 gaia_source by LINCC Frameworks, "
                               "AWS Open Data (STScI MAST)",
                "tiles": sources,
            },
            "tiles": variant_tiles,
        }
        for name, body in (("partition_info.csv", partition_info),
                           ("metadata.json", json.dumps(metadata, indent=2).encode())):
            path = workdir / variant.name / name
            path.write_bytes(body)
            store.put(f"{OUTPUT_PREFIX}/{variant.name}/{name}", path, sha256_file(path),
                      compress=False)
        summary[variant.name] = {
            "rows": rows,
            "megabytes": round(size / 1e6, 1),
            "bytes_per_row": round(size / rows, 1),
            "full_dr3_estimate_gb": round(size / rows * SOURCE_ROWS / 1e9, 1),
            "mean_row_group_kb": round(
                size / sum(t["row_groups"] for t in variant_tiles) / 1e3, 1),
            "footer_kb": {t["path"]: round(t["footer_bytes"] / 1e3, 1) for t in variant_tiles},
        }
    return summary


def _output_schema(s3: pafs.S3FileSystem, tile: Tile) -> pa.Schema:
    """Source types for our columns, with each field's unit and description attached."""
    source = pq.read_schema(f"{SOURCE_BUCKET}/{SOURCE_ROOT}/{tile.relative_path}", filesystem=s3)
    fields = []
    for name, unit, description in COLUMNS:
        field = source.field(name)
        meta = {"description": description} | ({"unit": unit} if unit else {})
        fields.append(field.with_metadata(meta))
    return pa.schema(fields, metadata={"catalog": "gaia-dr3", "epoch": "2016.0"})


def _read_tile(s3: pafs.S3FileSystem, boto: Any, tile: Tile) -> tuple[pa.Table, dict]:
    key = f"{SOURCE_ROOT}/{tile.relative_path}"
    head = boto.head_object(Bucket=SOURCE_BUCKET, Key=key)
    parquet = pq.ParquetFile(f"{SOURCE_BUCKET}/{key}", filesystem=s3)
    expected = parquet.metadata.num_rows

    started = time.monotonic()
    table = parquet.read(columns=[c for c, _, _ in COLUMNS])
    log.info("read %s: %d rows, %d columns in %.0fs", tile.relative_path, table.num_rows,
             table.num_columns, time.monotonic() - started)

    if table.num_rows != expected:
        raise IngestError(f"{key}: read {table.num_rows} rows, footer says {expected}")
    if table["source_id"].null_count:
        raise IngestError(f"{key}: {table['source_id'].null_count} rows without source_id")
    # Every row must lie in its tile: its order-29 index, shifted down to the tile's
    # order, is the tile's pixel number.
    shift = 2 * (HEALPIX_INDEX_ORDER - tile.order)
    in_tile = pc.equal(pc.shift_right(table["_healpix_29"], shift), tile.npix)
    if not pc.all(in_tile).as_py():
        raise IngestError(f"{key}: rows whose position is outside the tile")

    return table, {
        "path": tile.relative_path,
        "rows": expected,
        "bytes": head["ContentLength"],
        "etag": head["ETag"].strip('"'),
        "last_modified": head["LastModified"].isoformat(),
    }


def _describe_output(path: Path, tile: Tile) -> dict[str, Any]:
    metadata = pq.read_metadata(path)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    return {
        "path": tile.relative_path,
        "rows": metadata.num_rows,
        "row_groups": metadata.num_row_groups,
        "bytes": path.stat().st_size,
        "footer_bytes": metadata.serialized_size,
        "sha256": digest,
    }
