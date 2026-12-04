"""The Gaia DR4 subset on R2: core tiles holding every gaia_source row in 44 columns, and an
aligned companion of astrophysical parameters. GAIA_DR4.md (repo root) is the plan.

Source: ESA's bulk repository, VOParquet served by CDN77 at cdn.gea.esac.esa.int. The CDN
serves files but not listings, so files are listed through the bucket behind it. Every
table used here is split into the same 1,788 "regions": HEALPix pixels at orders 2 to 6,
named by a hexadecimal base pixel and one digit 0-3 per level below it. Rows are grouped
by the order-12 pixel their source_id encodes.

Output, in DR3's layout so the Worker's reader (api/src/gaia/catalog.ts) reads both:
  catalogs/gaia/dr4/<build>/      core
  catalogs/gaia/dr4-ap/<build>/   companion
each with
  dataset/Norder=k/Dir=d/Npix=p.parquet   one tile per region
  partition_info.csv                      every region
  metadata.json                           columns, units, tiles
  provenance.json                         the source files and the counts behind the build

A tile holds the rows whose position lies in its pixel, sorted by _healpix_29 (ESA's
healpix29), in 25,000-row groups. The companion tile holds the same rows in the same order
in the same row groups, so a location found in a core tile reads the companion's row.

Two passes, because a few rows sit outside the region their id puts them in:
 1. Each region is read (only the needed column chunks, with ranged reads pinned to the
    ETags the listing gave), joined, sorted and split. Rows whose position lies in the
    region are written to a local stage as its core and companion tiles; the strays (about
    0.003% of rows) are written beside them with the tile they belong to.
 2. Each tile takes its incoming strays, is checked and is uploaded.
Then partition_info.csv, metadata.json and provenance.json publish the core build, and
then the companion. Rerunning resumes: a staged region whose sources and layout match is
not read again, and an uploaded tile whose sources, strays and layout match is skipped.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import shutil
import threading
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from .config import Config, ingest_version
from .downloads import sha256_file
from .gaia_tiles import BUILD_NAME, CODEC, ROW_GROUP_ROWS, Tile, _read_columns
from .rawstore import R2RawStore, open_raw_store
from .releases import IngestError

log = logging.getLogger(__name__)

CDN = "https://cdn.gea.esac.esa.int"
LISTING = "https://gaia-dr4.eu-1.cdn77-storage.com"
ROOT = "Gaia/gdr4"
FOLDERS = {
    "gaia_source": "GaiaSource",
    "dr3_neighbourhood": "Cross_match/Dr3Neighbourhood",
    "ap_xp": "Astrophysical_parameters/ApXp",
    "qso_candidates": "Extra-galactic/QsoCandidates",
    "galaxy_candidates": "Extra-galactic/GalaxyCandidates",
}
DR4_SOURCES = 2_000_033_276          # gaia_source rows, as ESA's archive and readme give them
CORE_ROOT = "catalogs/gaia/dr4"
COMPANION_ROOT = "catalogs/gaia/dr4-ap"
LINKS_ROOT = "catalogs/gaia/dr4-links"
LINK_ROW_GROUP_ROWS = 10_000
INDEX_COLUMN = "_healpix_29"
HEALPIX_INDEX_ORDER = 29
SOURCE_ID_ORDER = 12                 # a source_id holds its order-12 pixel above bit 35
LAYOUT_VERSION = 1                   # bump when the build's logic changes what a tile holds
# Our tiles (core and companion) take about 0.76 bytes per byte of ESA's GaiaSource files.
STAGE_BYTES_PER_SOURCE_BYTE = 0.8

# (column, unit, description). Types are kept exactly as ESA publishes them.
CORE_COLUMNS: list[tuple[str, str | None, str]] = [
    ("source_id", None, "Gaia DR4 source identifier. It can name a different source than the "
     "same number in DR3: use dr3_source_id"),
    ("ra", "deg", "Right ascension (ICRS) at epoch J2017.5"),
    ("dec", "deg", "Declination (ICRS) at epoch J2017.5"),
    ("ra_error", "mas", "Standard error of ra, times cos(dec)"),
    ("dec_error", "mas", "Standard error of dec"),
    ("parallax", "mas", "Parallax as published. Subtract tentative_parallax_bias before "
     "computing a distance"),
    ("parallax_error", "mas", "Standard error of parallax"),
    ("pmra", "mas/yr", "Proper motion in right ascension, times cos(dec)"),
    ("pmra_error", "mas/yr", "Standard error of pmra"),
    ("pmdec", "mas/yr", "Proper motion in declination"),
    ("pmdec_error", "mas/yr", "Standard error of pmdec"),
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
     "Radial velocity, where measured; radial_velocity_origin names the module"),
    ("radial_velocity_error", "km/s", "Uncertainty of radial_velocity"),
    ("grvs_mag", "mag", "Integrated G_RVS magnitude"),
    ("grvs_mag_error", "mag", "Uncertainty of grvs_mag"),
    ("ruwe", None, "Renormalised unit weight error (astrometric quality)"),
    ("astrometric_params", None,
     "Bit mask of the astrometric parameters provided, in DR4's codes (not DR3's "
     "astrometric_params_solved): 3 position only, 31 five parameters, 95 five parameters "
     "and pseudocolour; other values mark non-single-star solutions"),
    ("ref_epoch", "yr", "Reference epoch of the astrometry (2017.5)"),
    ("tentative_parallax_bias", "mas",
     "ESA's parallax zero-point for this source: the corrected parallax is "
     "parallax - tentative_parallax_bias"),
    ("astrometry_origin", None,
     "Module that supplied the astrometry (e.g. all_source_astrometry, nss_two_body_orbit)"),
    ("g_photometry_origin", None, "Module that supplied the G-band photometry"),
    ("colour_origin", None, "Module that supplied the BP and RP photometry"),
    ("radial_velocity_origin", None, "Module that supplied the radial velocity"),
    ("unreliable_astrometry", None, "ESA flags the astrometry as unreliable"),
    ("unreliable_g_photometry", None, "ESA flags the G-band mean flux as unreliable"),
    ("phot_variable_flag", None, "Photometric variability flag"),
    ("dr3_source_id", None,
     "The Gaia DR3 source this one probably is (dr3_neighbourhood's probable match); null "
     "when there is none, or more than one"),
    (INDEX_COLUMN, None,
     "HEALPix nested index of (ra, dec) at order 29 (ESA's healpix29); rows are sorted by it"),
]


def _bounded(name: str, unit: str | None, what: str) -> list[tuple[str, str | None, str]]:
    return [(name, unit, what),
            (f"{name}_lower", unit, f"16th percentile of {name}"),
            (f"{name}_upper", unit, f"84th percentile of {name}")]


GSP_PHOT = "model fit (GSP-Phot) to the BP/RP spectrum, parallax and photometry"
FLAME = "FLAME, from GSP-Phot's parameters and stellar evolution models"
COMPANION_COLUMNS: list[tuple[str, str | None, str]] = [
    ("source_id", None, "Gaia DR4 source identifier; the core tile's, row for row"),
    # ESA's choice for each source, as gaia_source gives it. No uncertainties are published.
    ("ap_origin", None, "Module whose teff, logg and mh ESA prefers for this source"),
    ("teff", "K", "Effective temperature ESA prefers for this source (ap_origin). "
     "No uncertainty is published"),
    ("logg", "log(cm/s^2)", "Surface gravity ESA prefers for this source (ap_origin). "
     "No uncertainty is published"),
    ("mh", "dex", "Metallicity [M/H] ESA prefers for this source (ap_origin). "
     "No uncertainty is published"),
    ("extinction_origin", None, "Module whose ag and ebpminrp ESA prefers for this source"),
    ("ag", "mag", "G-band extinction ESA prefers for this source (extinction_origin). "
     "No uncertainty is published"),
    ("ebpminrp", "mag", "E(BP-RP) reddening ESA prefers for this source (extinction_origin). "
     "No uncertainty is published"),
    ("classprob_dsc_combmod_star", None,
     "Probability of being a star (DSC-Combmod). A probability, not a classification"),
    ("classprob_dsc_combmod_quasar", None,
     "Probability of being a quasar (DSC-Combmod). On its own it gives an impure sample: "
     "see in_qso_candidates"),
    ("classprob_dsc_combmod_galaxy", None,
     "Probability of being a galaxy (DSC-Combmod). On its own it gives an impure sample: "
     "see in_galaxy_candidates"),
    ("in_qso_candidates", None, "The source is in ESA's quasar candidate table"),
    ("in_galaxy_candidates", None, "The source is in ESA's galaxy candidate table"),
    *_bounded("teff_gspphot", "K", f"Effective temperature from a {GSP_PHOT}"),
    *_bounded("logg_gspphot", "log(cm/s^2)", f"Surface gravity from a {GSP_PHOT}"),
    *_bounded("mh_gspphot", "dex", f"Metallicity [M/H] from a {GSP_PHOT}"),
    *_bounded("distance_gspphot", "pc",
              f"Distance from a {GSP_PHOT}, using ESA's parallax zero-point: a model "
              "estimate, not 1/parallax"),
    *_bounded("ag_gspphot", "mag", f"G-band extinction from a {GSP_PHOT}"),
    *_bounded("ebpminrp_gspphot", "mag", f"E(BP-RP) reddening from a {GSP_PHOT}"),
    *_bounded("radius_gspphot", "R_sun", f"Radius from a {GSP_PHOT}"),
    ("libname_gspphot", None, "GSP-Phot's best-fitting model library"),
    *_bounded("radius_flame", "R_sun", f"Radius from {FLAME} (GSP-Phot temperature and "
              "FLAME luminosity)"),
    *_bounded("lum_flame", "L_sun", f"Luminosity from {FLAME} (G, extinction, distance and "
              "a bolometric correction)"),
    *_bounded("mass_flame", "M_sun", f"Mass from {FLAME}"),
    *_bounded("age_flame", "Gyr", f"Age from {FLAME}"),
    *_bounded("evolstage_flame", None, f"Evolutionary stage from {FLAME}"),
    ("flags_flame", None, "FLAME's quality flags"),
    ("teff_espucd", "K", "Effective temperature of an ultracool dwarf, from its RP spectrum "
     "(ESP-UCD)"),
    ("teff_espucd_uncertainty", "K", "Uncertainty of teff_espucd"),
    ("flags_espucd", None, "ESP-UCD's quality flags"),
    ("spectraltype_espels", None, "Spectral type tag from the emission-line star classifier "
     "(ESP-ELS). A class tag, with no uncertainty"),
    ("flags_espels_spectraltype", None, "ESP-ELS's quality flag on spectraltype_espels"),
]

CORE_NAMES = [c for c, _, _ in CORE_COLUMNS]
COMPANION_NAMES = [c for c, _, _ in COMPANION_COLUMNS]
# What each source table gives. ESA's healpix29 becomes _healpix_29; dr3_source_id and the
# candidate flags are made by the build.
GAIA_SOURCE_READ = ([c for c in CORE_NAMES if c not in ("dr3_source_id", INDEX_COLUMN)]
                    + ["healpix29"]
                    + COMPANION_NAMES[1:COMPANION_NAMES.index("in_qso_candidates")])
AP_XP_READ = ["source_id"] + COMPANION_NAMES[COMPANION_NAMES.index("teff_gspphot"):]
NEIGHBOURHOOD_READ = ["source_id", "dr3_source_id", "probable_match"]
STRAY_TARGET = ("_target_order", "_target_npix")


def layout() -> dict[str, Any]:
    """Everything a tile's bytes depend on besides its sources."""
    return {"version": LAYOUT_VERSION, "core": CORE_NAMES, "companion": COMPANION_NAMES,
            "row_group_rows": ROW_GROUP_ROWS, "compression": CODEC, "sort": INDEX_COLUMN}


def fingerprint() -> str:
    return hashlib.sha256(json.dumps(layout(), sort_keys=True).encode()).hexdigest()[:16]


# --- Regions -------------------------------------------------------------------------------

REGION = re.compile(r"/region=([0-9A-B][0-3]*)/")


def region_tile(region: str) -> Tile:
    """The HEALPix pixel an ESA region names: a hexadecimal base pixel (0 to B), then one
    digit 0 to 3 per level below it."""
    if not re.fullmatch(r"[0-9A-B][0-3]*", region):
        raise IngestError(f"{region!r} isn't an ESA region name")
    npix = int(region[0], 16)
    for digit in region[1:]:
        npix = npix * 4 + int(digit)
    return Tile(order=len(region) - 1, npix=npix)


def assign_tiles(index29: np.ndarray, tiles: set[Tile]) -> tuple[np.ndarray, np.ndarray]:
    """The tile (order, npix) holding each order-29 index, among `tiles`, which must cover
    the sky without overlapping. Raises if an index falls in none of them."""
    index29 = np.asarray(index29, dtype=np.int64)
    orders = np.full(len(index29), -1, dtype=np.int64)
    npixes = np.full(len(index29), -1, dtype=np.int64)
    by_order: dict[int, np.ndarray] = {}
    for tile in tiles:
        by_order.setdefault(tile.order, []).append(tile.npix)  # type: ignore[arg-type]
    for order, pixels in sorted(by_order.items()):
        pixel = index29 >> (2 * (HEALPIX_INDEX_ORDER - order))
        hit = np.isin(pixel, np.asarray(pixels, dtype=np.int64)) & (orders < 0)
        orders[hit] = order
        npixes[hit] = pixel[hit]
    if (orders < 0).any():
        raise IngestError(f"{int((orders < 0).sum())} positions lie in no tile of the build")
    return orders, npixes


def in_tile(index29: pa.ChunkedArray | pa.Array, tile: Tile) -> pa.Array:
    shift = 2 * (HEALPIX_INDEX_ORDER - tile.order)
    return pc.equal(pc.shift_right(index29, shift), tile.npix)


# --- ESA's repository -----------------------------------------------------------------------

@dataclass(frozen=True)
class EsaFile:
    key: str
    size: int
    etag: str

    @property
    def region(self) -> str:
        match = REGION.search(self.key)
        if not match:
            raise IngestError(f"{self.key} has no region in its path")
        return match.group(1)

    def record(self) -> dict[str, Any]:
        return {"key": self.key, "bytes": self.size, "etag": self.etag}


S3 = "{http://s3.amazonaws.com/doc/2006-03-01/}"


def parse_listing(xml: bytes) -> tuple[list[EsaFile], str | None]:
    """The Parquet files in one page of an S3 ListObjects answer, and the marker to ask for
    the next page (None on the last)."""
    root = ET.fromstring(xml)
    files = [EsaFile(key=c.findtext(f"{S3}Key"), size=int(c.findtext(f"{S3}Size")),
                     etag=c.findtext(f"{S3}ETag").strip('"'))
             for c in root.iter(f"{S3}Contents")]
    truncated = root.findtext(f"{S3}IsTruncated") == "true"
    marker = (root.findtext(f"{S3}NextMarker") or (files[-1].key if files else None)
              if truncated else None)
    return [f for f in files if f.key.endswith(".parquet")], marker


class Esa:
    """ESA's DR4 bulk repository: listed through the bucket, read through the CDN."""

    def __init__(self, connections: int):
        self.http = httpx.Client(
            limits=httpx.Limits(max_connections=connections + 8,
                                max_keepalive_connections=connections + 8),
            timeout=httpx.Timeout(300, connect=30), follow_redirects=False,
            headers={"User-Agent": "arcosmos-ingest (Gaia DR4 subset)"})
        self.pool = ThreadPoolExecutor(connections, thread_name_prefix="dr4-fetch")

    def close(self) -> None:
        self.pool.shutdown(cancel_futures=True)
        self.http.close()

    def _get(self, url: str, headers: dict[str, str] | None = None,
             expect: tuple[int, ...] = (200,)) -> httpx.Response:
        delay = 1.0
        for attempt in range(7):
            try:
                response = self.http.get(url, headers=headers)
                if response.status_code in expect:
                    return response
                if response.status_code == 412:
                    raise IngestError(f"{url} changed since it was listed (its ETag no longer "
                                      "matches). Start a new build.")
                if response.status_code not in (429, 500, 502, 503, 504):
                    raise IngestError(f"{url}: HTTP {response.status_code}")
                problem = f"HTTP {response.status_code}"
            except httpx.TransportError as exc:
                problem = repr(exc)
            if attempt == 6:
                raise IngestError(f"{url}: {problem}, after {attempt + 1} tries")
            log.debug("%s: %s; retrying in %.0f s", url, problem, delay)
            time.sleep(delay)
            delay *= 2
        raise AssertionError("unreachable")

    def list(self, folder: str) -> list[EsaFile]:
        files: list[EsaFile] = []
        marker: str | None = ""
        while marker is not None:
            query = httpx.QueryParams({"prefix": f"{ROOT}/{folder}/data/", "marker": marker})
            page, marker = parse_listing(self._get(f"{LISTING}/?{query}").content)
            files += page
        if not files:
            raise IngestError(f"ESA's repository lists no files under {ROOT}/{folder}/data/")
        return files

    def read(self, file: EsaFile, columns: list[str]) -> tuple[pa.Table, int, int]:
        """Some columns of a file: the table, the rows its footer declares, bytes fetched."""
        url = f"{CDN}/{file.key}"

        def fetch(start: int, end: int) -> bytes:
            # A range covering the whole file (a file smaller than the footer read) may be
            # answered 200 rather than 206; the length check below holds either way.
            whole = start == 0 and end == file.size
            body = self._get(url, {"Range": f"bytes={start}-{end - 1}",
                                   "If-Match": f'"{file.etag}"'},
                             expect=(206, 200) if whole else (206,)).content
            if len(body) != end - start:
                raise IngestError(f"{url}: asked for {end - start} bytes at {start}, "
                                  f"got {len(body)}")
            return body

        table, rows, fetched = _read_columns(fetch, self.pool, file.size, columns, url)
        if table.num_rows != rows:
            raise IngestError(f"{url}: read {table.num_rows} rows, its footer says {rows}")
        return table, rows, fetched


# --- Pass 1: a region, read, joined and split -----------------------------------------------

@dataclass
class _Job:
    esa: Esa
    store: R2RawStore
    name: str
    stage: Path
    sources: dict[str, dict[str, list[EsaFile]]]   # region -> table -> files
    tiles: dict[str, Tile]                          # region -> tile, every region of DR4
    fingerprint: str
    core_schema: pa.Schema | None = None
    companion_schema: pa.Schema | None = None
    lock: threading.Lock = field(default_factory=threading.Lock)

    def staged(self, kind: str, region: str) -> Path:
        return self.stage / kind / f"{region}.{'json' if kind == 'done' else 'parquet'}"

    def sources_digest(self, region: str) -> str:
        files = sorted((table, f.key, f.etag, f.size)
                       for table, fs in self.sources[region].items() for f in fs)
        return hashlib.sha256(json.dumps(files).encode()).hexdigest()


def _read_all(job: _Job, region: str, table: str, columns: list[str]) -> tuple[pa.Table, int, int]:
    files = job.sources[region].get(table) or []
    if not files:
        raise IngestError(f"Region {region} has no {FOLDERS[table]} files")
    parts, rows, fetched = [], 0, 0
    for file in sorted(files, key=lambda f: f.key):
        part, n, f = job.esa.read(file, columns)
        parts.append(part)
        rows += n
        fetched += f
    return pa.concat_tables(parts), rows, fetched


def _unique(ids: pa.ChunkedArray | pa.Array, what: str) -> None:
    if ids.null_count:
        raise IngestError(f"{what}: {ids.null_count} rows without source_id")
    if pc.count_distinct(ids).as_py() != len(ids):
        raise IngestError(f"{what}: a source_id appears more than once")


def _schema(table: pa.Table, columns: list[tuple[str, str | None, str]],
            meta: dict[str, str]) -> pa.Schema:
    fields = []
    for name, unit, description in columns:
        info = {"description": description} | ({"unit": unit} if unit else {})
        fields.append(table.schema.field(name).with_metadata(info))
    return pa.schema(fields, metadata=meta)


def _replace(tmp: Path, path: Path, tries: int = 20) -> None:
    """Rename `tmp` to `path`. On Windows a scanner (Defender, the search indexer) can hold a
    file just written for a moment, and the rename fails with a sharing violation: wait and
    try again, for up to about a minute and a half."""
    for attempt in range(tries):
        try:
            tmp.replace(path)
            return
        except PermissionError:
            if attempt == tries - 1:
                raise
            time.sleep(0.5 * (attempt + 1))


def write_tile(table: pa.Table, path: Path) -> dict[str, Any]:
    """Write a tile in the build's layout, check it reads back identical, and describe it."""
    encodings = {f.name: "BYTE_STREAM_SPLIT" for f in table.schema
                 if pa.types.is_floating(f.type)}
    encodings |= {name: "DELTA_BINARY_PACKED" for name in ("source_id", INDEX_COLUMN,
                                                            "dr3_source_id")
                  if name in table.column_names}
    strings = [f.name for f in table.schema if pa.types.is_string(f.type)]
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    pq.write_table(table, tmp, row_group_size=ROW_GROUP_ROWS, compression=CODEC,
                   use_dictionary=strings or False, column_encoding=encodings,
                   write_statistics=True)
    if not pq.read_table(tmp).equals(table):
        raise IngestError(f"{tmp} doesn't read back identical to its rows")
    _replace(tmp, path)
    written = pq.read_metadata(path)
    return {"rows": written.num_rows, "row_groups": written.num_row_groups,
            "bytes": path.stat().st_size, "footer_bytes": written.serialized_size,
            "sha256": sha256_file(path)}


def _stage_region(job: _Job, region: str) -> dict[str, Any]:
    """Read, join and split one region onto the stage; returns its record. A region staged
    before from the same sources with the same layout isn't read again."""
    tile = job.tiles[region]
    done = job.staged("done", region)
    digest = job.sources_digest(region)
    if done.exists():
        record = json.loads(done.read_text())
        if record["sources"] == digest and record["layout"] == job.fingerprint:
            return record | {"fetched": 0, "skipped": True}

    gs, gs_rows, fetched = _read_all(job, region, "gaia_source", GAIA_SOURCE_READ)
    _unique(gs["source_id"], f"{region} gaia_source")
    # ESA groups rows by the pixel their id encodes: check, since the strays rely on it.
    id_pixel = pc.shift_right(gs["source_id"], 35 + 2 * (SOURCE_ID_ORDER - tile.order))
    if not pc.all(pc.equal(id_pixel, tile.npix)).as_py():
        raise IngestError(f"Region {region}: rows whose source_id lies outside the region")
    gs = gs.rename_columns([INDEX_COLUMN if c == "healpix29" else c for c in gs.column_names])

    nb, _, f = _read_all(job, region, "dr3_neighbourhood", NEIGHBOURHOOD_READ)
    fetched += f
    probable = nb.filter(pc.fill_null(nb["probable_match"], False))
    counts = pc.value_counts(probable["source_id"])
    ambiguous = counts.filter(pc.greater(counts.field("counts"), 1)).field("values")
    links = probable.filter(pc.invert(pc.is_in(probable["source_id"], value_set=ambiguous)))
    links = links.select(["source_id", "dr3_source_id"])

    ap, _, f = _read_all(job, region, "ap_xp", AP_XP_READ)
    fetched += f
    _unique(ap["source_id"], f"{region} ap_xp")
    ap_kept = ap.filter(pc.is_in(ap["source_id"], value_set=gs["source_id"]))

    qso, _, f = _read_all(job, region, "qso_candidates", ["source_id"])
    fetched += f
    galaxies, _, f = _read_all(job, region, "galaxy_candidates", ["source_id"])
    fetched += f

    sources_in = gs.num_rows
    ap_rows, ap_outside = ap.num_rows, ap.num_rows - ap_kept.num_rows
    rows = (gs.join(links, "source_id", join_type="left outer")
              .join(ap_kept, "source_id", join_type="left outer"))
    del gs, nb, probable, links, ap, ap_kept  # a dense region is 3.5 million rows: free early
    rows = rows.append_column("in_qso_candidates",
                              pc.is_in(rows["source_id"], value_set=qso["source_id"]))
    rows = rows.append_column("in_galaxy_candidates",
                              pc.is_in(rows["source_id"], value_set=galaxies["source_id"]))
    rows = rows.sort_by([(INDEX_COLUMN, "ascending"), ("source_id", "ascending")])
    if rows.num_rows != sources_in:
        raise IngestError(f"Region {region}: joining changed the row count")
    linked = pc.sum(pc.is_valid(rows["dr3_source_id"])).as_py() or 0
    quasars = pc.sum(rows["in_qso_candidates"]).as_py() or 0
    galaxy_count = pc.sum(rows["in_galaxy_candidates"]).as_py() or 0

    with job.lock:
        if job.core_schema is None:
            job.core_schema = _schema(rows, CORE_COLUMNS, {"catalog": "gaia-dr4",
                                                           "epoch": "2017.5"})
            job.companion_schema = _schema(rows, COMPANION_COLUMNS,
                                           {"catalog": "gaia-dr4-ap", "epoch": "2017.5"})

    stays = in_tile(rows[INDEX_COLUMN], tile)
    kept = rows.filter(stays)
    strays = rows.filter(pc.invert(stays))
    del rows
    core = pa.Table.from_arrays(kept.select(CORE_NAMES).columns, schema=job.core_schema)
    companion = pa.Table.from_arrays(kept.select(COMPANION_NAMES).columns,
                                     schema=job.companion_schema)
    del kept
    core_record = write_tile(core, job.staged("core", region))
    kept_rows = core.num_rows
    del core
    companion_record = write_tile(companion, job.staged("companion", region))
    del companion
    stray_path = job.staged("strays", region)
    if strays.num_rows:
        orders, npixes = assign_tiles(strays[INDEX_COLUMN].to_numpy(), set(job.tiles.values()))
        strays = (strays.select(list(dict.fromkeys(CORE_NAMES + COMPANION_NAMES)))
                        .append_column(STRAY_TARGET[0], pa.array(orders))
                        .append_column(STRAY_TARGET[1], pa.array(npixes)))
        stray_path.parent.mkdir(parents=True, exist_ok=True)
        pq.write_table(strays, stray_path, compression="zstd")
    else:
        stray_path.unlink(missing_ok=True)

    record = {
        "region": region, "sources": digest, "layout": job.fingerprint,
        "rows_read": gs_rows, "rows_kept": kept_rows, "strays_out": strays.num_rows,
        "dr3_linked": linked, "dr3_ambiguous": len(ambiguous),
        "ap_xp_rows": ap_rows, "ap_xp_rows_outside_gaia_source": ap_outside,
        "qso_candidates": quasars, "galaxy_candidates": galaxy_count,
        "staged_bytes": core_record["bytes"] + companion_record["bytes"],
    }
    done.parent.mkdir(parents=True, exist_ok=True)
    done.write_text(json.dumps(record))
    return record | {"fetched": fetched, "skipped": False}


# --- Pass 2: a tile, completed and uploaded --------------------------------------------------

def merge_strays(core: pa.Table, companion: pa.Table, incoming: pa.Table | None
                 ) -> tuple[pa.Table, pa.Table]:
    """A tile's core and companion with its incoming strays added, sorted as a tile is, and
    still aligned row for row."""
    if not pc.all(pc.equal(core["source_id"], companion["source_id"])).as_py():
        raise IngestError("The staged core and companion aren't aligned")
    if incoming is None or incoming.num_rows == 0:
        return core, companion
    both = pa.Table.from_arrays(
        core.columns + companion.drop_columns(["source_id"]).columns,
        names=core.column_names + companion.column_names[1:])
    both = pa.concat_tables([both, incoming.select(both.column_names).cast(both.schema)])
    both = both.sort_by([(INDEX_COLUMN, "ascending"), ("source_id", "ascending")])
    return (pa.Table.from_arrays(both.select(core.column_names).columns, schema=core.schema),
            pa.Table.from_arrays(both.select(companion.column_names).columns,
                                 schema=companion.schema))


def _tile_digest(job: _Job, region: str, incoming: pa.Table | None) -> str:
    ids = sorted(incoming["source_id"].to_pylist()) if incoming is not None else []
    senders = sorted({json.loads(job.staged("done", r).read_text())["sources"]
                      for r in _senders(job, incoming)})
    body = {"sources": job.sources_digest(region), "strays": ids, "senders": senders,
            "layout": job.fingerprint}
    return hashlib.sha256(json.dumps(body).encode()).hexdigest()


def _senders(job: _Job, incoming: pa.Table | None) -> set[str]:
    if incoming is None:
        return set()
    return set(incoming["_from_region"].to_pylist())


def _uploaded(job: _Job, key: str, digest: str) -> dict[str, Any] | None:
    head = job.store.head(key)
    meta = (head or {}).get("Metadata", {})
    if meta.get("tile-digest") != digest:
        return None
    return {"rows": int(meta["rows"]), "row_groups": int(meta["row-groups"]),
            "bytes": head["ContentLength"], "footer_bytes": int(meta["footer-bytes"]),
            "sha256": meta["sha256"]}


def _publish_tile(job: _Job, region: str, incoming: pa.Table | None) -> dict[str, Any]:
    tile = job.tiles[region]
    digest = _tile_digest(job, region, incoming)
    keys = {"core": f"{CORE_ROOT}/{job.name}/{tile.relative_path}",
            "companion": f"{COMPANION_ROOT}/{job.name}/{tile.relative_path}"}
    done = {kind: _uploaded(job, key, digest) for kind, key in keys.items()}
    if all(done.values()):
        return {"region": region, "path": tile.relative_path, **done,
                "strays_in": 0 if incoming is None else incoming.num_rows, "skipped": True}

    paths = {kind: job.staged(kind, region) for kind in keys}
    missing = [str(p) for p in paths.values() if not p.exists()]
    if missing:
        job.staged("done", region).unlink(missing_ok=True)
        raise IngestError(f"Region {region} isn't staged ({', '.join(missing)}); the next "
                          "run stages it again")
    try:
        core, companion = merge_strays(pq.read_table(paths["core"]),
                                       pq.read_table(paths["companion"]), incoming)
        if pc.count_distinct(core["source_id"]).as_py() != core.num_rows:
            raise IngestError(f"Tile {tile.relative_path}: a source_id appears more than once")
        if not pc.all(in_tile(core[INDEX_COLUMN], tile)).as_py():
            raise IngestError(f"Tile {tile.relative_path}: rows whose position is outside it")
        if not pc.all(pc.equal(core["source_id"], companion["source_id"])).as_py():
            raise IngestError(f"Tile {tile.relative_path}: core and companion aren't aligned")
    except (IngestError, pa.ArrowInvalid) as exc:
        # Staged inputs that fail the checks are never uploaded: stage the region afresh.
        job.staged("done", region).unlink(missing_ok=True)
        raise IngestError(f"Region {region}'s staged tiles fail the checks ({exc}); the next "
                          "run stages it again") from exc

    # The staged tiles are never changed here: a tile with incoming strays is written to
    # out/, so a run stopped at any moment leaves the stage as pass 1 made it.
    records = {}
    outputs = {}
    for kind, table in (("core", core), ("companion", companion)):
        path = paths[kind]
        if incoming is not None and incoming.num_rows:
            path = outputs[kind] = job.stage / "out" / kind / f"{region}.parquet"
            write_tile(table, path)
        record = {"rows": table.num_rows} | _describe(path)
        job.store.put(keys[kind], path, record["sha256"], compress=False, metadata={
            "tile-digest": digest, "layout": job.fingerprint, "rows": str(record["rows"]),
            "row-groups": str(record["row_groups"]),
            "footer-bytes": str(record["footer_bytes"]), "region": region})
        records[kind] = record
    for path in outputs.values():
        path.unlink(missing_ok=True)
    return {"region": region, "path": tile.relative_path, **records,
            "strays_in": 0 if incoming is None else incoming.num_rows, "skipped": False}


def _describe(path: Path) -> dict[str, Any]:
    written = pq.read_metadata(path)
    return {"row_groups": written.num_row_groups, "bytes": path.stat().st_size,
            "footer_bytes": written.serialized_size, "sha256": sha256_file(path)}


# --- The build -------------------------------------------------------------------------------

class _Progress:
    def __init__(self, what: str, total: int):
        self.what, self.total, self.done = what, total, 0
        self.fetched = self.written = 0
        self.started = time.monotonic()
        self.lock = threading.Lock()

    def step(self, name: str, message: str, fetched: int = 0, written: int = 0) -> None:
        with self.lock:
            self.done += 1
            self.fetched += fetched
            self.written += written
            elapsed = time.monotonic() - self.started
            left = elapsed / self.done * (self.total - self.done)
            log.info("%s [%d/%d] %s: %s; %.0f Mbps in, %.0f Mbps out, %.0f min left",
                     self.what, self.done, self.total, name, message,
                     self.fetched * 8 / elapsed / 1e6, self.written * 8 / elapsed / 1e6,
                     left / 60)


def _run(pool_size: int, items: list[str], task, progress: _Progress, describe) -> dict[str, Any]:
    results, failed = {}, []
    with ThreadPoolExecutor(pool_size, thread_name_prefix="dr4-region") as pool:
        futures = {pool.submit(task, item): item for item in items}
        for future in as_completed(futures):
            item = futures[future]
            try:
                results[item] = result = future.result()
                progress.step(item, *describe(result))
            except Exception:  # one region's failure mustn't stop the rest; a rerun retries it
                log.exception("%s failed", item)
                failed.append(item)
    if failed:
        raise IngestError(f"{len(failed)} of {len(items)} regions failed (see the log): "
                          f"{', '.join(sorted(failed)[:10])}. Run the same command again: "
                          "finished regions are skipped.")
    return results


def _incoming(job: _Job, regions: list[str]) -> dict[str, pa.Table]:
    """Each tile's incoming strays, from every staged region's strays."""
    by_target: dict[Tile, list[pa.Table]] = {}
    for region in regions:
        path = job.staged("strays", region)
        if not path.exists():
            continue
        strays = pq.read_table(path)
        strays = strays.append_column("_from_region", pa.array([region] * strays.num_rows))
        order, npix = (strays[c].to_numpy() for c in STRAY_TARGET)
        for target in {(int(o), int(n)) for o, n in zip(order, npix)}:
            mask = pc.and_(pc.equal(strays[STRAY_TARGET[0]], target[0]),
                           pc.equal(strays[STRAY_TARGET[1]], target[1]))
            by_target.setdefault(Tile(*target), []).append(strays.filter(mask))
    region_of = {tile: region for region, tile in job.tiles.items()}
    return {region_of[t]: pa.concat_tables(parts).sort_by("source_id")
            for t, parts in by_target.items()}


def build(cfg: Config, *, name: str, stage: Path | None = None, regions: list[str] | None = None,
          workers: int = 6) -> dict[str, Any]:
    """Build catalogs/gaia/dr4/<name>/ and catalogs/gaia/dr4-ap/<name>/ from every region,
    or only `regions` (published as partial builds, for testing)."""
    if not BUILD_NAME.fullmatch(name):
        raise IngestError(f"Build name {name!r}: use lowercase letters, digits and hyphens")
    store = open_raw_store(cfg)
    if not isinstance(store, R2RawStore):
        raise IngestError("The Gaia build is written to R2. Set the R2_* variables in "
                          "ingest/.env.")
    for root in (CORE_ROOT, COMPANION_ROOT):
        if store.head(f"{root}/{name}/metadata.json"):
            raise IngestError(f"Build {name} is already published ({root}/{name}/metadata.json "
                              "exists) and is never changed. Pass a new --build.")
    stage = (stage or cfg.data_dir / "gaia" / "dr4-stage") / name
    esa = Esa(connections=max(32, workers * 8))
    started = time.monotonic()
    try:
        listed = {table: esa.list(folder) for table, folder in FOLDERS.items()}
        sources: dict[str, dict[str, list[EsaFile]]] = {}
        for table, files in listed.items():
            for file in files:
                sources.setdefault(file.region, {}).setdefault(table, []).append(file)
        all_regions = sorted(r for r, tables in sources.items() if "gaia_source" in tables)
        tiles = {r: region_tile(r) for r in all_regions}
        selected = sorted(regions) if regions else all_regions
        unknown = [r for r in selected if r not in tiles]
        if unknown:
            raise IngestError(f"Not a region of Gaia DR4's GaiaSource: {', '.join(unknown)}")

        need = STAGE_BYTES_PER_SOURCE_BYTE * sum(
            f.size for r in selected for f in sources[r]["gaia_source"])
        stage.mkdir(parents=True, exist_ok=True)
        free = shutil.disk_usage(stage).free
        if free < need:
            raise IngestError(f"The stage {stage} has {free / 1e9:.0f} GB free; the build "
                              f"needs about {need / 1e9:.0f} GB. Pass --stage on a larger "
                              "disk.")
        job = _Job(esa=esa, store=store, name=name, stage=stage, sources=sources, tiles=tiles,
                   fingerprint=fingerprint())
        log.info("Gaia DR4 build %s: %d of %d regions, %d at a time, staged in %s, into "
                 "r2://%s/%s/%s and %s/%s", name, len(selected), len(all_regions), workers,
                 stage, store.bucket, CORE_ROOT, name, COMPANION_ROOT, name)

        staged = _run(workers, selected, lambda r: _stage_region(job, r),
                      _Progress("stage", len(selected)),
                      lambda r: ("already staged" if r["skipped"] else
                                 f"{r['rows_kept']:,} rows, {r['strays_out']} strays, "
                                 f"{r['fetched'] / 1e6:.0f} MB in", r["fetched"], 0))
        incoming = _incoming(job, selected)
        unplaced = sum(t.num_rows for r, t in incoming.items() if r not in staged)
        if unplaced:
            log.info("Partial build: %d strays belong to tiles outside it and aren't placed",
                     unplaced)
        uploaded = _run(workers, selected, lambda r: _publish_tile(job, r, incoming.get(r)),
                        _Progress("upload", len(selected)),
                        lambda r: ("already uploaded" if r["skipped"] else
                                   f"{r['core']['rows']:,} rows (+{r['strays_in']} strays), "
                                   f"{(r['core']['bytes'] + r['companion']['bytes']) / 1e6:.0f}"
                                   " MB out", 0,
                                   0 if r["skipped"] else
                                   r["core"]["bytes"] + r["companion"]["bytes"]))
    finally:
        esa.close()

    ordered = [uploaded[r] for r in sorted(uploaded, key=lambda r: tiles[r].relative_path)]
    rows = sum(r["core"]["rows"] for r in ordered)
    rows_read = sum(staged[r]["rows_read"] for r in selected)
    complete = regions is None
    if complete and (rows != DR4_SOURCES or rows_read != DR4_SOURCES):
        raise IngestError(f"The build holds {rows:,} sources from {rows_read:,} rows read; "
                          f"expected {DR4_SOURCES:,}. Not publishing it.")

    totals = {key: sum(staged[r][key] for r in selected)
              for key in ("rows_read", "strays_out", "dr3_linked", "dr3_ambiguous",
                          "ap_xp_rows", "ap_xp_rows_outside_gaia_source", "qso_candidates",
                          "galaxy_candidates")}
    partition_info = "Norder,Npix\n" + "".join(
        f"{t.order},{t.npix}\n" for t in sorted(tiles.values(), key=lambda t: (t.order, t.npix)))
    common = {
        "release": "Gaia DR4",
        "build": name,
        "status": "complete" if complete else "partial: only the listed tiles are present",
        "epoch": 2017.5,
        "frame": "ICRS",
        "built_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "ingest_version": ingest_version(),
        "layout_fingerprint": job.fingerprint,
        "row_group_rows": ROW_GROUP_ROWS,
        "compression": CODEC,
        "sort": INDEX_COLUMN,
        "healpix_index_order": HEALPIX_INDEX_ORDER,
        "rows": rows,
        "plan": "GAIA_DR4.md in the arcosmos repository",
    }
    provenance = {
        "release": "Gaia DR4",
        "build": name,
        "repository": f"{CDN}/{ROOT}/",
        "listing": f"{LISTING}/?prefix={ROOT}/",
        "license": "CC BY-NC 3.0 IGO (https://www.cosmos.esa.int/web/gaia-users/license); "
                   "commercial use needs ESA's authorisation",
        "credit": "ESA/Gaia/DPAC",
        "tables": FOLDERS,
        "counts": totals | {"rows": rows, "strays_placed": sum(r["strays_in"] for r in ordered)},
        "rules": [
            "A tile holds the rows whose position (ESA's healpix29) lies in its pixel. ESA "
            "groups rows by the pixel their source_id encodes; the few that lie outside it "
            "are moved to the tile that holds their position.",
            "dr3_source_id is dr3_neighbourhood's probable match, null where a source has "
            "none or more than one (dr3_ambiguous).",
            "The companion holds every core row in the same order and row groups; ap_xp rows "
            "of sources outside gaia_source aren't kept.",
            "in_qso_candidates and in_galaxy_candidates are membership of ESA's "
            "qso_candidates and galaxy_candidates tables.",
        ],
        "regions": [{"region": r, "tile": tiles[r].relative_path,
                     "files": {t: [f.record() for f in fs]
                               for t, fs in sorted(sources[r].items())},
                     "counts": {k: v for k, v in staged[r].items()
                                if k not in ("region", "sources", "layout", "fetched",
                                             "skipped", "staged_bytes")}}
                    for r in selected],
    }

    def publish(root: str, metadata: dict[str, Any]) -> None:
        prefix = f"{root}/{name}"
        for file_name, body in (("partition_info.csv", partition_info.encode()),
                                ("provenance.json", json.dumps(provenance, indent=1).encode()),
                                ("metadata.json", json.dumps(metadata, indent=1).encode())):
            path = stage / file_name
            path.write_bytes(body)
            store.put(f"{prefix}/{file_name}", path, sha256_file(path), compress=False)
            path.unlink()

    def tiles_of(kind: str) -> list[dict[str, Any]]:
        return [{"path": r["path"], "region": r["region"]} | r[kind] for r in ordered]

    # The core first: the Worker opens a build once metadata.json exists.
    publish(CORE_ROOT, common | {
        "catalog": "gaia-dr4", "companion": f"{COMPANION_ROOT}/{name}",
        "bytes": sum(r["core"]["bytes"] for r in ordered),
        "columns": [{"name": c, "unit": u, "description": d} for c, u, d in CORE_COLUMNS],
        "tiles": tiles_of("core")})
    publish(COMPANION_ROOT, common | {
        "catalog": "gaia-dr4-ap", "core": f"{CORE_ROOT}/{name}",
        "aligned": "Each tile holds the core tile's rows in the same order and row groups.",
        "bytes": sum(r["companion"]["bytes"] for r in ordered),
        "columns": [{"name": c, "unit": u, "description": d} for c, u, d in COMPANION_COLUMNS],
        "tiles": tiles_of("companion")})
    for kind in ("core", "companion", "strays", "done"):
        for region in selected:
            job.staged(kind, region).unlink(missing_ok=True)
    for kind in ("core", "companion"):
        for region in selected:
            (stage / "out" / kind / f"{region}.parquet").unlink(missing_ok=True)
    for leftover in stage.rglob("*.tmp"):  # writes cut short by a stopped run
        leftover.unlink(missing_ok=True)

    core_bytes = sum(r["core"]["bytes"] for r in ordered)
    companion_bytes = sum(r["companion"]["bytes"] for r in ordered)
    return {
        "build": name,
        "core": f"r2://{store.bucket}/{CORE_ROOT}/{name}",
        "companion": f"r2://{store.bucket}/{COMPANION_ROOT}/{name}",
        "status": common["status"],
        "tiles": len(ordered),
        "rows": rows,
        "core_gigabytes": round(core_bytes / 1e9, 2),
        "companion_gigabytes": round(companion_bytes / 1e9, 2),
        "core_bytes_per_row": round(core_bytes / rows, 1) if rows else None,
        "companion_bytes_per_row": round(companion_bytes / rows, 1) if rows else None,
        "downloaded_gigabytes": round(sum(staged[r]["fetched"] for r in selected) / 1e9, 2),
        "counts": provenance["counts"],
        "minutes": round((time.monotonic() - started) / 60, 1),
    }


# --- DR3 to DR4, where DR4 renumbered a source -------------------------------------------------

def renumbered_links(dr3: np.ndarray, dr4: np.ndarray) -> tuple[np.ndarray, np.ndarray, int]:
    """The probable matches whose DR4 number differs from the DR3 one, one per DR3 source:
    a DR3 source matched by more than one such DR4 source is ambiguous and left out. Returns
    the DR3 ids (sorted), their DR4 ids, and how many DR3 sources were left out."""
    keep = dr3 != dr4
    dr3, dr4 = dr3[keep], dr4[keep]
    order = np.argsort(dr3, kind="stable")
    dr3, dr4 = dr3[order], dr4[order]
    unique, counts = np.unique(dr3, return_counts=True)
    single = np.isin(dr3, unique[counts == 1])
    return dr3[single], dr4[single], int((counts > 1).sum())


def build_links(cfg: Config, *, name: str, workers: int = 6) -> dict[str, Any]:
    """Build catalogs/gaia/dr4-links/<name>/: for every Gaia DR3 source whose probable DR4
    match (dr3_neighbourhood) carries another number, that DR4 source id. The other 97% keep
    their number, which the API checks first (a DR4 row of the same number whose
    dr3_source_id names the DR3 source).

    Rows are partitioned by the order-12 pixel the DR3 id encodes, on the DR4 build's tiles,
    and sorted by dr3_source_id in 10,000-row groups: a lookup reads one row group of one tile.
    """
    if not BUILD_NAME.fullmatch(name):
        raise IngestError(f"Build name {name!r}: use lowercase letters, digits and hyphens")
    store = open_raw_store(cfg)
    if not isinstance(store, R2RawStore):
        raise IngestError("The Gaia links are written to R2. Set the R2_* variables in ingest/.env.")
    prefix = f"{LINKS_ROOT}/{name}"
    if store.head(f"{prefix}/metadata.json"):
        raise IngestError(f"Build {name} is already published ({prefix}/metadata.json exists) and "
                          "is never changed. Pass a new --build.")
    started = time.monotonic()
    esa = Esa(connections=max(32, workers * 8))
    try:
        files = esa.list(FOLDERS["dr3_neighbourhood"])
        by_region: dict[str, list[EsaFile]] = {}
        for file in files:
            by_region.setdefault(file.region, []).append(file)
        tiles = {r: region_tile(r) for r in by_region}
        counts = {"probable": 0, "same_number": 0}
        parts: list[tuple[np.ndarray, np.ndarray]] = []
        lock = threading.Lock()

        def read(region: str) -> dict[str, Any]:
            dr3s, dr4s, fetched, probable = [], [], 0, 0
            for file in sorted(by_region[region], key=lambda f: f.key):
                table, _, f = esa.read(file, NEIGHBOURHOOD_READ)
                fetched += f
                table = table.filter(pc.fill_null(table["probable_match"], False))
                probable += table.num_rows
                dr3s.append(table["dr3_source_id"].to_numpy())
                dr4s.append(table["source_id"].to_numpy())
            dr3, dr4 = np.concatenate(dr3s), np.concatenate(dr4s)
            with lock:
                counts["probable"] += probable
                counts["same_number"] += int((dr3 == dr4).sum())
                parts.append((dr3[dr3 != dr4], dr4[dr3 != dr4]))
            return {"fetched": fetched, "probable": probable, "renumbered": int((dr3 != dr4).sum())}

        _run(workers, sorted(by_region), read, _Progress("links", len(by_region)),
             lambda r: (f"{r['probable']:,} probable, {r['renumbered']:,} renumbered",
                        r["fetched"], 0))
    finally:
        esa.close()

    dr3, dr4, ambiguous = renumbered_links(np.concatenate([p[0] for p in parts]),
                                           np.concatenate([p[1] for p in parts]))
    index29 = (dr3 >> 35) << (2 * (HEALPIX_INDEX_ORDER - SOURCE_ID_ORDER))
    orders, npixes = assign_tiles(index29, set(tiles.values()))
    workdir = cfg.data_dir / "gaia" / "dr4-links" / name
    records: list[dict[str, Any]] = []
    keys = orders * (1 << 40) + npixes
    boundaries = np.flatnonzero(np.diff(keys[np.argsort(keys, kind="stable")])) + 1
    order = np.argsort(keys, kind="stable")
    with ThreadPoolExecutor(16, thread_name_prefix="dr4-links") as pool:
        def upload(group: np.ndarray) -> dict[str, Any]:
            tile = Tile(int(orders[group[0]]), int(npixes[group[0]]))
            rows = np.sort(group)  # dr3 is sorted, so by position in it
            table = pa.table({"dr3_source_id": pa.array(dr3[rows]), "source_id": pa.array(dr4[rows])})
            path = workdir / tile.relative_path
            path.parent.mkdir(parents=True, exist_ok=True)
            pq.write_table(table, path, row_group_size=LINK_ROW_GROUP_ROWS, compression=CODEC,
                           use_dictionary=False, write_statistics=True,
                           column_encoding={"dr3_source_id": "DELTA_BINARY_PACKED"})
            record = {"path": tile.relative_path, "rows": table.num_rows} | _describe(path)
            store.put(f"{prefix}/{tile.relative_path}", path, record["sha256"], compress=False)
            path.unlink()
            return record
        records = sorted(pool.map(upload, np.split(order, boundaries)), key=lambda r: r["path"])

    partition_info = "Norder,Npix\n" + "".join(
        f"{t.order},{t.npix}\n" for t in sorted(tiles.values(), key=lambda t: (t.order, t.npix)))
    metadata = {
        "catalog": "gaia-dr4-links", "release": "Gaia DR4", "build": name, "status": "complete",
        "epoch": 2017.5, "frame": "ICRS",
        "built_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "ingest_version": ingest_version(), "row_group_rows": LINK_ROW_GROUP_ROWS,
        "compression": CODEC, "sort": "dr3_source_id",
        "partition": "the order-12 pixel the DR3 source id encodes, on the DR4 build's tiles",
        "rows": int(len(dr3)), "bytes": sum(r["bytes"] for r in records),
        "counts": counts | {"renumbered": int(len(dr3)), "ambiguous_left_out": ambiguous},
        "rule": "Gaia DR3 sources whose probable DR4 match (dr3_neighbourhood) has another "
                "number. A DR3 source probably matched by two or more renumbered DR4 sources "
                "is left out (ambiguous_left_out).",
        "columns": [
            {"name": "dr3_source_id", "unit": None, "description": "Gaia DR3 source identifier"},
            {"name": "source_id", "unit": None,
             "description": "Gaia DR4 source identifier of its probable match"},
        ],
        "source": {"repository": f"{CDN}/{ROOT}/{FOLDERS['dr3_neighbourhood']}/",
                   "files": [f.record() for f in sorted(files, key=lambda f: f.key)]},
        "tiles": records,
    }
    workdir.mkdir(parents=True, exist_ok=True)
    for file_name, body in (("partition_info.csv", partition_info.encode()),
                            ("metadata.json", json.dumps(metadata, indent=1).encode())):
        path = workdir / file_name
        path.write_bytes(body)
        store.put(f"{prefix}/{file_name}", path, sha256_file(path), compress=False)
        path.unlink()
    return {"build": name, "uri": f"r2://{store.bucket}/{prefix}", "tiles": len(records),
            "counts": metadata["counts"], "megabytes": round(metadata["bytes"] / 1e6, 1),
            "minutes": round((time.monotonic() - started) / 60, 1)}
