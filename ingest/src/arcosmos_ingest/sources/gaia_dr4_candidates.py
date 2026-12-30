"""Gaia DR4's exoplanet candidates, with the solutions that made each one.

Gaia DR4 lists 9,595 exoplanet candidates (gaia_exoplanet_candidates, in the bulk
repository's Performance_verification folder; Gaia Collaboration & Sozzetti 2026). Each
names a DR4 source and how it was found, by its id's prefix: an astrometric orbit
(Gaia-ASOI-), a transit (Gaia-TROI-) or a radial-velocity orbit (Gaia-RVOI-). The values
that make it a candidate are in other DR4 tables, read here for the candidates' sources
alone:

  gaia_exoplanet_candidates      the list itself, as published
  nss_two_body_orbit             orbital solutions: Campbell and Thiele-Innes elements
  nss_two_body_orbit_supp        the same, for bright sources the main table misses
  nss_multiple_orbits            acceleration, jerk and two-companion solutions
  nss_multiple_orbits_supp
  nss_masses                     masses of each solution's primary and companion
  nss_masses_supp
  vari_planetary_transit         transit period, depth and duration
  nss_orbital_alternative_validation_criteria_k1_a0   ESA's checks of OrbitalAlternative
  nss_orbital_alternative_validation_criteria_k1_a23  ... of Acceleration and Jerk
  nss_orbital_alternative_validation_criteria_k2_a0   ... of OrbitalAlternativeMultiple
  hosts                          each candidate's source in our DR4 build (some columns)

Columns keep ESA's names, types and documentation (the VOTable each VOParquet file
carries). ESA writes an empty string for a missing text value; it loads as null. Every
row of the other ESA tables here is about a candidate's source: the rest of those tables
isn't taken. Each is read whole from ESA's files and filtered (about 3.1 GB, mostly
nss_two_body_orbit), so a release's snapshot holds only the rows kept.

`hosts` comes from our own DR4 build on R2 (catalogs/gaia/dr4/<build>), not from ESA:
each candidate source's gaia_source row in 15 columns, its DR3 counterpart
(dr3_source_id) among them, and its class probabilities from the companion. A source is
looked for in the tile its id points to, then around it, since a source can sit outside
the pixel its id encodes. The API reads it to name each candidate's host and to place it.

ESA documents the list's source_id as a DR4 id, but 9 candidates carried over from DR3
(DR3 SB1 and DR3 planetary transit solutions, WASP-11 among them) give their DR3 id,
which DR4 renumbered. A source not found under its number is looked up as a DR3 id in our
DR3-to-DR4 links (catalogs/gaia/dr4-links/<build>), and its probable DR4 match is the
host. `hosts.candidate_source_id` is the number the list gives, `found_by` says which way
it was found, and the solution tables are filtered by the hosts' DR4 ids as well.

DR4's dr3_neighbourhood gives no DR3 counterpart for many sources with a non-single-star
solution (643 of the hosts on 2026-12-13). Most of them are the DR3 source of their own
number, but a shared number proves nothing across releases. So for each host with no
dr3_source_id, hosts carries that DR3 source's position, motion and G from our DR3 build
(catalogs/gaia/dr3/<build>), found as a host is found, and the DR4 source the links give
it when DR4 renumbered it (`same_number_dr3_*`). The API takes the two for one source only
where that DR3 source, moved to DR4's epoch, lies within 1" of the host and the G magnitudes
are within 1 (sameSourceByPosition in api/src/v1/gaia-objects.ts), as GET /objects does.
"""

from __future__ import annotations

import csv
import io
import json
import logging
import time
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import psycopg
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
from cdshealpix import nested
from psycopg import sql

from .. import releases
from ..config import Config
from ..downloads import DownloadedFile, sha256_file
from ..gaia_dr4 import (CDN, COMPANION_COLUMNS, COMPANION_ROOT, CORE_COLUMNS, CORE_ROOT,
                        HEALPIX_INDEX_ORDER, INDEX_COLUMN, LINKS_ROOT, SOURCE_ID_ORDER, Esa,
                        EsaFile)
from ..gaia_release import LICENSE, MISSION_PAPER
from ..gaia_tiles import OUTPUT_ROOT as DR3_ROOT
from ..gaia_tiles import Tile, _read_columns
from ..pgload import RESERVED_COLUMNS
from ..pipeline import LoadedTable, Snapshot, content_sha256, downloaded_snapshot
from ..rawstore import R2RawStore
from ..releases import Column, IngestError
from ..votable import parse_fields
from .cds_catalogs import GAIA_ACKNOWLEDGEMENT

log = logging.getLogger(__name__)

VOTABLE_KEY = b"IVOA.VOTable-Parquet.content"
CANDIDATES = "gaia_exoplanet_candidates"
HOSTS = "hosts"
HOSTS_UNIQUE = ("candidate_source_id",)
HOSTS_INDEXED = ("source_id", "dr3_source_id")


@dataclass(frozen=True)
class EsaTable:
    name: str          # ESA's table name, and the view's
    folder: str        # under Gaia/gdr4/ in ESA's repository
    indexed: tuple[str, ...] = ("source_id",)
    unique: tuple[str, ...] = ()


CANDIDATE_TABLE = EsaTable(CANDIDATES, "Performance_verification/GaiaExoplanetCandidates",
                           indexed=("source_id", "gaia_confirmed_id"),
                           unique=("gaia_candidate_id",))
# Read whole, then filtered to the candidates' sources.
SOLUTION_TABLES = (
    EsaTable("nss_two_body_orbit", "Non-single_stars/NssTwoBodyOrbit",
             ("source_id", "solution_id")),
    EsaTable("nss_two_body_orbit_supp", "Non-single_stars/NssTwoBodyOrbitSupp",
             ("source_id", "solution_id")),
    EsaTable("nss_multiple_orbits", "Non-single_stars/NssMultipleOrbits",
             ("source_id", "solution_id")),
    EsaTable("nss_multiple_orbits_supp", "Non-single_stars/NssMultipleOrbitsSupp",
             ("source_id", "solution_id")),
    EsaTable("nss_masses", "Non-single_stars/NssMasses", ("source_id", "solution_id")),
    EsaTable("nss_masses_supp", "Non-single_stars/NssMassesSupp", ("source_id", "solution_id")),
    EsaTable("vari_planetary_transit", "Variability/VariPlanetaryTransit",
             ("source_id", "solution_id")),
    EsaTable("nss_orbital_alternative_validation_criteria_k1_a0",
             "Performance_verification/NssOrbitalAlternativeValidationCriteriaK1A0"),
    EsaTable("nss_orbital_alternative_validation_criteria_k1_a23",
             "Performance_verification/NssOrbitalAlternativeValidationCriteriaK1A23"),
    EsaTable("nss_orbital_alternative_validation_criteria_k2_a0",
             "Performance_verification/NssOrbitalAlternativeValidationCriteriaK2A0"),
)
ESA_TABLES = (CANDIDATE_TABLE, *SOLUTION_TABLES)

# The hosts' columns, read from our DR4 build: the core tiles' and the companion's.
HOST_BUILD = "v1"
HOST_LINKS_BUILD = "v1"
# The hosts' own columns, before the build's.
HOST_KEYS = [
    ("candidate_source_id", None,
     "The source id gaia_exoplanet_candidates gives for this host: its DR4 source_id, or for "
     "a candidate carried over from Gaia DR3 whose source DR4 renumbered, that DR3 source_id "
     "(found_by dr3_neighbourhood)"),
    ("found_by", None,
     "How the host was found: source_id, the DR4 source of the candidate's number; or "
     "dr3_neighbourhood, the probable DR4 match (Gaia DR4 dr3_neighbourhood) of the DR3 "
     "source the candidate's number names"),
]
HOST_CORE = ["source_id", "dr3_source_id", "ra", "dec", "ra_error", "dec_error", "ra_dec_corr",
             "parallax", "parallax_error", "tentative_parallax_bias", "phot_g_mean_mag",
             "phot_bp_mean_mag", "phot_rp_mean_mag", "ruwe", "unreliable_astrometry"]
HOST_COMPANION = ["classprob_dsc_combmod_star", "classprob_dsc_combmod_quasar",
                  "classprob_dsc_combmod_galaxy", "in_qso_candidates", "in_galaxy_candidates"]
# The DR3 source of an unlinked host's own number: our DR3 build, and the columns taken from
# it, each as `same_number_dr3_<column>`, then the DR4 source the links give it, if any.
HOST_DR3_BUILD = "v2"
HOST_DR3_COLUMNS = {"ra": pa.float64(), "dec": pa.float64(), "pmra": pa.float64(),
                    "pmdec": pa.float64(), "parallax": pa.float64(),
                    "phot_g_mean_mag": pa.float32()}
SAME_NUMBER = "same_number_dr3_"
_SAME_NUMBER_NOTE = (
    "For a host with no dr3_source_id, of the Gaia DR3 source with the host's own source_id "
    "(our DR3 build); null for other hosts, and where DR3 has no source of that number. The "
    "API takes that source for the host's counterpart only where, moved to J2017.5, it lies "
    "within 1\" of the host and their G magnitudes are within 1 (same_source_id_and_position)")
HOST_SAME_NUMBER = [
    (f"{SAME_NUMBER}ra", "deg", f"Right ascension (ICRS) at epoch J2016.0. {_SAME_NUMBER_NOTE}"),
    (f"{SAME_NUMBER}dec", "deg", f"Declination (ICRS) at epoch J2016.0. {_SAME_NUMBER_NOTE}"),
    (f"{SAME_NUMBER}pmra", "mas/yr",
     f"Proper motion in right ascension, times cos(dec). {_SAME_NUMBER_NOTE}"),
    (f"{SAME_NUMBER}pmdec", "mas/yr", f"Proper motion in declination. {_SAME_NUMBER_NOTE}"),
    (f"{SAME_NUMBER}parallax", "mas", f"Parallax. {_SAME_NUMBER_NOTE}"),
    (f"{SAME_NUMBER}phot_g_mean_mag", "mag", f"G-band mean magnitude. {_SAME_NUMBER_NOTE}"),
    (f"{SAME_NUMBER}renumbered_to", None,
     "The DR4 source_id our DR3-to-DR4 links give that same-number DR3 source, where DR4 "
     "renumbered it: it is then another DR4 source, not this host"),
]
# How far around its id's pixel a source is looked for: its pixel, then rings of order-12
# pixels (each about 52" across). The API's search reaches about two pixels.
HOST_RINGS = 3
FETCH_ATTEMPTS = 5

ARROW_PG_TYPES = {
    "bool": "boolean", "int8": "smallint", "int16": "smallint", "int32": "integer",
    "int64": "bigint", "float": "real", "double": "double precision", "string": "text",
    "large_string": "text",
}

PAPER = ("Gaia Collaboration, Sozzetti A. et al. 2026, Gaia Data Release 4: the exoplanet "
         "candidate catalogue (submitted)")


@dataclass(frozen=True)
class GaiaDr4Candidates:
    catalog: releases.CatalogInfo = releases.CatalogInfo(
        id="gaia-dr4-exoplanet-candidates",
        name="Gaia DR4 exoplanet candidates",
        provider="ESA, Gaia Data Processing and Analysis Consortium (DPAC)",
        hosting_tier="hosted",
        description=(
            "Gaia DR4's list of exoplanet candidates (gaia_exoplanet_candidates), each found "
            "by an astrometric orbit, a transit or a radial-velocity orbit, with the DR4 "
            "solutions behind them: orbits (nss_two_body_orbit, nss_multiple_orbits and their "
            "supplements), masses (nss_masses), transits (vari_planetary_transit) and ESA's "
            "validation of orbital solutions, for the candidates' sources. Candidates, not "
            "confirmed planets: ESA flags those it found to be false positives."
        ),
        homepage_url="https://www.cosmos.esa.int/web/gaia/dr4",
        license=LICENSE,
        citation=(
            f"{MISSION_PAPER}; Gaia Collaboration, Brown A. & Vallenari A. 2026, Gaia Data "
            f"Release 4: content and properties (submitted); {PAPER}. {GAIA_ACKNOWLEDGEMENT}"
        ),
    )
    pg_schema: str = "gaia_dr4_candidates"
    schema_version: int = 1

    def snapshot(self, cfg: Config, conn: psycopg.Connection, *, release: str | None,
                 refresh: bool) -> Snapshot:
        if cfg.r2 is None:
            raise IngestError("gaia-dr4-candidates reads the candidates' hosts from the Gaia "
                              "DR4 build on R2: set the R2 variables in ingest/.env.")
        identifier = release or datetime.now(UTC).date().isoformat()
        workdir = cfg.data_dir / "downloads" / self.catalog.id / identifier
        files, extra = downloaded_snapshot(workdir, refresh, lambda w: _download(cfg, w))
        return Snapshot(
            release_identifier=identifier,
            content_sha256=content_sha256(files),
            source_url=f"{CDN}/Gaia/gdr4/",
            retrieved_at=max(f.retrieved_at for f in files),
            files=files,
            metadata={"tables": extra["tables"], "hosts": extra["hosts"]},
        )

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        paths = {f.name: f.path for f in snapshot.files}
        loaded = []
        for spec in ESA_TABLES:
            table = pq.read_table(paths[f"{spec.name}.parquet"])
            columns = esa_columns(table, spec.name)
            physical = f"{spec.name}_{suffix}"
            count = load_arrow(conn, self.pg_schema, physical, columns, table,
                               unique=spec.unique, indexed=spec.indexed)
            loaded.append(LoadedTable(spec.name, physical, columns, count,
                                      source_file=f"{spec.name}.parquet",
                                      details={"esa_folder": spec.folder},
                                      allow_empty=spec is not CANDIDATE_TABLE))
        hosts = pq.read_table(paths[f"{HOSTS}.parquet"])
        columns = host_columns(hosts)
        physical = f"{HOSTS}_{suffix}"
        count = load_arrow(conn, self.pg_schema, physical, columns, hosts,
                           unique=HOSTS_UNIQUE, indexed=HOSTS_INDEXED)
        loaded.append(LoadedTable(HOSTS, physical, columns, count,
                                  source_file=f"{HOSTS}.parquet",
                                  details=snapshot.metadata["hosts"]))
        return loaded

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        problems = []
        physical = {t.name: sql.Identifier(self.pg_schema, t.physical) for t in tables}
        counts = {t.name: t.row_count for t in tables}
        published = snapshot.metadata["tables"][CANDIDATES]["rows"]
        if counts[CANDIDATES] != published:
            problems.append(f"{CANDIDATES} loaded {counts[CANDIDATES]:,} rows; ESA's file "
                            f"holds {published:,}")
        (unnamed,) = conn.execute(sql.SQL(
            "select count(*) from {} where source_id is null or gaia_candidate_id is null"
        ).format(physical[CANDIDATES])).fetchone()
        if unnamed:
            problems.append(f"{unnamed} candidates lack a source or an id")
        (prefixes,) = conn.execute(sql.SQL(
            "select count(*) from {} where gaia_candidate_id !~ '^Gaia-(ASOI|TROI|RVOI)-[0-9]+$'"
        ).format(physical[CANDIDATES])).fetchone()
        if prefixes:
            problems.append(f"{prefixes} candidate ids aren't Gaia-ASOI-, Gaia-TROI- or "
                            "Gaia-RVOI- and a number: the API reads the method from the prefix")
        (homeless,) = conn.execute(sql.SQL(
            "select count(distinct c.source_id) from {} c left join {} h "
            "on h.candidate_source_id = c.source_id where h.source_id is null"
        ).format(physical[CANDIDATES], physical[HOSTS])).fetchone()
        if homeless:
            problems.append(f"{homeless} candidate sources weren't found in the Gaia DR4 "
                            f"build {snapshot.metadata['hosts']['build']}")
        for spec in SOLUTION_TABLES:
            (strays,) = conn.execute(sql.SQL(
                "select count(*) from {} t where not exists "
                "(select from {} h where t.source_id in (h.source_id, h.candidate_source_id))"
            ).format(physical[spec.name], physical[HOSTS])).fetchone()
            if strays:
                problems.append(f"{spec.name} has {strays} rows for sources no candidate's "
                                "host is")
        return problems


JOB = GaiaDr4Candidates()


# --- Download ------------------------------------------------------------------------------

def _download(cfg: Config, workdir: Path) -> tuple[list[DownloadedFile], dict[str, Any]]:
    esa = Esa(16)
    files: list[DownloadedFile] = []
    tables: dict[str, Any] = {}
    try:
        listed = esa.list(CANDIDATE_TABLE.folder)
        if len(listed) != 1:
            raise IngestError(f"expected one file under {CANDIDATE_TABLE.folder}, found "
                              f"{len(listed)}")
        body = _whole(esa, listed[0])
        candidates = pq.read_table(io.BytesIO(body))
        path = workdir / f"{CANDIDATES}.parquet"
        path.write_bytes(body)  # as published
        files.append(_record(path, f"{CDN}/{listed[0].key}"))
        tables[CANDIDATES] = {"folder": CANDIDATE_TABLE.folder, "files": 1,
                              "bytes": listed[0].size, "rows": candidates.num_rows}
        sources = pc.unique(candidates["source_id"].combine_chunks())
        log.info("%s: %d candidates on %d sources", CANDIDATES, candidates.num_rows,
                 len(sources))

        hosts, found = read_hosts(cfg, sources.to_numpy())
        path = workdir / f"{HOSTS}.parquet"
        pq.write_table(hosts, path, compression="zstd")
        hosts_file = _record(path, f"r2://{cfg.r2.bucket}/{CORE_ROOT}/{HOST_BUILD}/")
        # A renumbered host's solutions are under its DR4 id.
        sources = pc.unique(pa.concat_arrays([sources, hosts["source_id"].combine_chunks()]))

        with ThreadPoolExecutor(16, thread_name_prefix="dr4-candidates") as pool:
            for spec in SOLUTION_TABLES:
                listed = esa.list(spec.folder)
                parts = list(pool.map(lambda f: _filtered(esa, f, sources), listed))
                kept = _concat([p for p, _ in parts]).sort_by(_order(parts[0][0]))
                path = workdir / f"{spec.name}.parquet"
                pq.write_table(kept, path, compression="zstd")
                files.append(_record(path, f"{CDN}/Gaia/gdr4/{spec.folder}/data/"))
                tables[spec.name] = {"folder": spec.folder, "files": len(listed),
                                     "bytes": sum(f.size for f in listed),
                                     "rows_read": sum(n for _, n in parts),
                                     "rows": kept.num_rows}
                log.info("%s: kept %d of %d rows from %d files", spec.name, kept.num_rows,
                         tables[spec.name]["rows_read"], len(listed))
    finally:
        esa.close()
    files.append(hosts_file)
    return files, {"tables": tables, "hosts": found}


def _whole(esa: Esa, file: EsaFile) -> bytes:
    body = esa._get(f"{CDN}/{file.key}", {"If-Match": f'"{file.etag}"'}).content
    if len(body) != file.size:
        raise IngestError(f"{file.key}: {len(body)} bytes, listed as {file.size}")
    return body


def _filtered(esa: Esa, file: EsaFile, sources: pa.Array) -> tuple[pa.Table, int]:
    """A file's rows about the candidates' sources, and how many rows it had."""
    table = pq.read_table(io.BytesIO(_whole(esa, file)))
    return table.filter(pc.is_in(table["source_id"], value_set=sources)), table.num_rows


def _concat(parts: list[pa.Table]) -> pa.Table:
    """The files' rows as one table, with the first file's schema and VOTable."""
    schema = parts[0].schema
    for part in parts[1:]:
        if not part.schema.equals(schema, check_metadata=False):
            raise IngestError(f"ESA's files disagree on their columns: {part.schema} "
                              f"against {schema}")
    return pa.concat_tables([p.replace_schema_metadata(schema.metadata) for p in parts])


def _order(table: pa.Table) -> list[tuple[str, str]]:
    keys = [k for k in ("source_id", "solution_id", "solution_type") if k in table.column_names]
    return [(k, "ascending") for k in keys]


def _record(path: Path, source_url: str) -> DownloadedFile:
    return DownloadedFile(name=path.name, source_url=source_url, sha256=sha256_file(path),
                          bytes=path.stat().st_size,
                          retrieved_at=datetime.now(UTC).isoformat())


# --- Hosts, from our DR4 build -------------------------------------------------------------

def index29_range(pixel12: int) -> tuple[int, int]:
    """The order-29 HEALPix indices inside an order-12 pixel: [start, end)."""
    shift = 2 * (HEALPIX_INDEX_ORDER - SOURCE_ID_ORDER)
    return pixel12 << shift, (pixel12 + 1) << shift


def tile_of(partitions: set[Tile], pixel12: int) -> Tile | None:
    for order in range(SOURCE_ID_ORDER, -1, -1):
        tile = Tile(order, pixel12 >> (2 * (SOURCE_ID_ORDER - order)))
        if tile in partitions:
            return tile
    return None


def rings(pixels: Iterable[int], count: int) -> list[set[int]]:
    """The order-12 pixels around some pixels, ring by ring outward: the first ring holds
    their neighbours, the next those ring's neighbours not seen yet, and so on."""
    seen = set(pixels)
    edge = np.fromiter(seen, dtype=np.uint64)
    out = []
    for _ in range(count):
        around = nested.neighbours(edge, SOURCE_ID_ORDER).ravel()
        ring = {int(p) for p in around if p >= 0} - seen
        seen |= ring
        out.append(ring)
        edge = np.fromiter(ring, dtype=np.uint64) if ring else np.zeros(0, np.uint64)
    return out


@dataclass(frozen=True)
class _Tiles:
    """A Gaia build's tiles to search: where they are, each file's size, the partitions,
    the columns read (source_id first), and an aligned companion's (root, sizes, columns)."""
    root: str
    sizes: dict[str, int]
    partitions: set[Tile]
    columns: list[str]
    companion: tuple[str, dict[str, int], list[str]] | None = None


def with_same_number(hosts: pa.Table, same: pa.Table | None,
                     renumbered: dict[int, int]) -> pa.Table:
    """The hosts with HOST_SAME_NUMBER's columns appended, from the DR3 rows found under
    unlinked hosts' numbers (`same`) and the DR4 source the links give each of those."""
    rows = {r["source_id"]: r for r in (same.to_pylist() if same is not None else [])}
    ids = hosts["source_id"].to_pylist()
    found = [rows.get(s) if d is None else None
             for s, d in zip(ids, hosts["dr3_source_id"].to_pylist(), strict=True)]
    for column, kind in HOST_DR3_COLUMNS.items():
        hosts = hosts.append_column(f"{SAME_NUMBER}{column}",
                                    pa.array([r[column] if r else None for r in found], kind))
    return hosts.append_column(f"{SAME_NUMBER}renumbered_to", pa.array(
        [renumbered.get(s) if r else None for s, r in zip(ids, found, strict=True)],
        pa.int64()))


class Builds:
    """Reads rows of our Gaia builds on R2 by source id. Close it, or use it with `with`."""

    def __init__(self, cfg: Config):
        self.store = R2RawStore(cfg.r2, cfg.data_dir)
        self.fetch_pool = ThreadPoolExecutor(32, thread_name_prefix="hosts-fetch")

    def __enter__(self) -> Builds:
        return self

    def __exit__(self, *_: object) -> None:
        self.fetch_pool.shutdown()

    def get(self, key: str, start: int | None = None, end: int | None = None) -> bytes:
        extra = {"Range": f"bytes={start}-{end - 1}"} if start is not None else {}
        for attempt in range(FETCH_ATTEMPTS):
            try:
                body = self.store.client.get_object(Bucket=self.store.bucket, Key=key,
                                               **extra)["Body"].read()
                break
            except Exception as exc:  # noqa: BLE001 - R2 reads stall now and then; retried
                if attempt == FETCH_ATTEMPTS - 1:
                    raise
                log.warning("%s: %s; retrying", key, exc)
                time.sleep(2 ** attempt)
        if start is not None and len(body) != end - start:
            raise IngestError(f"{key}: asked for {end - start} bytes at {start}, got {len(body)}")
        return body

    def complete(self, root: str) -> dict[str, Any]:
        metadata = json.loads(self.get(f"{root}/metadata.json"))
        if metadata.get("status") != "complete":
            raise IngestError(f"r2://{self.store.bucket}/{root} is {metadata.get('status')}, not "
                              "complete")
        return metadata

    def partitions_of(self, root: str) -> set[Tile]:
        return {Tile(int(r["Norder"]), int(r["Npix"])) for r in csv.DictReader(
            io.StringIO(self.get(f"{root}/partition_info.csv").decode()))}

    def tiles_of(self, root: str, columns: list[str],
                 companion: tuple[str, list[str]] | None = None) -> _Tiles:
        def sizes(root: str) -> dict[str, int]:
            return {t["path"]: t["bytes"] for t in self.complete(root)["tiles"]}
        return _Tiles(root, sizes(root), self.partitions_of(root), columns,
                      None if companion is None else
                      (companion[0], sizes(companion[0]), companion[1]))

    def search(self, tiles: _Tiles, tile: Tile, pixels: set[int],
               wanted: set[int]) -> pa.Table | None:
        ranges = sorted(index29_range(p) for p in pixels)

        def groups(metadata: pq.FileMetaData) -> list[int]:
            index = metadata.schema.to_arrow_schema().get_field_index(INDEX_COLUMN)
            chosen = []
            for g in range(metadata.num_row_groups):
                stats = metadata.row_group(g).column(index).statistics
                if any(stats.min < end and stats.max >= start for start, end in ranges):
                    chosen.append(g)
            return chosen

        chosen: list[int] = []

        def remember(metadata: pq.FileMetaData) -> list[int]:
            chosen.extend(groups(metadata))
            return chosen

        path = tile.relative_path
        core, _, _ = _read_columns(lambda s, e: self.get(f"{tiles.root}/{path}", s, e),
                                   self.fetch_pool, tiles.sizes[path], tiles.columns, path, remember)
        if not chosen:
            return None
        rows = core
        if tiles.companion is not None:
            root, sizes, columns = tiles.companion
            companion, _, _ = _read_columns(
                lambda s, e: self.get(f"{root}/{path}", s, e), self.fetch_pool, sizes[path], columns,
                path, lambda _: chosen)
            if not pc.all(pc.equal(core["source_id"], companion["source_id"])).as_py():
                raise IngestError(f"{path}: the core and companion tiles aren't aligned")
            for name in columns:
                if name != "source_id":
                    rows = rows.append_column(name, companion[name])
        value_set = pa.array(sorted(wanted), type=pa.int64())
        return rows.filter(pc.is_in(rows["source_id"], value_set=value_set))

    def find(self, tiles: _Tiles, ids: set[int],
             label: str) -> tuple[pa.Table | None, set[int], list[dict]]:
        """The rows of these ids in a build, the ids not found, and each ring's pass."""
        remaining = set(ids)
        by_ring: list[dict[int, set[int]]] = [{} for _ in range(HOST_RINGS + 1)]
        for source in remaining:
            by_ring[0][source] = {source >> 35}
            for depth, ring in enumerate(rings([source >> 35], HOST_RINGS), start=1):
                by_ring[depth][source] = ring
        found: list[pa.Table] = []
        passes = []
        with ThreadPoolExecutor(12, thread_name_prefix="hosts-tile") as tile_pool:
            for depth in range(HOST_RINGS + 1):
                if not remaining:
                    break
                by_tile: dict[Tile, tuple[set[int], set[int]]] = {}
                for source in remaining:
                    for pixel in by_ring[depth][source]:
                        tile = tile_of(tiles.partitions, pixel)
                        if tile is None:
                            continue
                        pixels, sources = by_tile.setdefault(tile, (set(), set()))
                        pixels.add(pixel)
                        sources.add(source)
                started = time.monotonic()
                parts = [p for p in tile_pool.map(lambda item: self.search(tiles, item[0], *item[1]),
                                                  by_tile.items()) if p is not None]
                hits = pa.concat_tables(parts) if parts else None
                got = set(hits["source_id"].to_pylist()) & remaining if hits else set()
                if hits is not None and got:
                    found.append(hits.filter(pc.is_in(
                        hits["source_id"], value_set=pa.array(sorted(got), pa.int64()))))
                remaining -= got
                passes.append({"search": label, "ring": depth, "tiles": len(by_tile),
                               "found": len(got),
                               "seconds": round(time.monotonic() - started, 1)})
                log.info("hosts by %s, ring %d: %d found in %d tiles (%.0f s); %d left", label,
                         depth, len(got), len(by_tile), time.monotonic() - started,
                         len(remaining))
        return (pa.concat_tables(found) if found else None), remaining, passes

    def renumbered(self, dr3_ids: set[int]) -> dict[int, int]:
        """The DR4 id of each DR3 id's probable match, where DR4 renumbered it."""
        root = f"{LINKS_ROOT}/{HOST_LINKS_BUILD}"
        written = {t["path"] for t in self.complete(root)["tiles"]}
        link_tiles = self.partitions_of(root)
        by_tile: dict[Tile, set[int]] = {}
        for dr3 in dr3_ids:
            tile = tile_of(link_tiles, dr3 >> 35)
            if tile is not None and tile.relative_path in written:
                by_tile.setdefault(tile, set()).add(dr3)
        out: dict[int, int] = {}
        for tile, wanted in by_tile.items():
            table = pq.read_table(io.BytesIO(self.get(f"{root}/{tile.relative_path}")))
            table = table.filter(pc.is_in(table["dr3_source_id"],
                                          value_set=pa.array(sorted(wanted), pa.int64())))
            out.update(zip(table["dr3_source_id"].to_pylist(), table["source_id"].to_pylist()))
        return out


def read_hosts(cfg: Config, source_ids: np.ndarray) -> tuple[pa.Table, dict[str, Any]]:
    """Each candidate source's row of our DR4 build, core and companion columns, and how
    they were found. A source is looked for in the order-12 pixel its id encodes, then in
    the rings around it (a source's position can lie outside that pixel). One not found is
    looked up as a DR3 id in the links build, and its probable DR4 match is looked for
    the same way. A host with no DR3 counterpart gets the DR3 source of its own number,
    found the same way in our DR3 build (with_same_number)."""
    with Builds(cfg) as builds:
        dr4 = builds.tiles_of(f"{CORE_ROOT}/{HOST_BUILD}", HOST_CORE,
                              (f"{COMPANION_ROOT}/{HOST_BUILD}", ["source_id", *HOST_COMPANION]))
        numbers = {int(s) for s in source_ids}
        direct, missing, passes = builds.find(dr4, numbers, "source_id")
        links = builds.renumbered(missing)
        log.info("hosts: %d of %d not found are DR3 ids DR4 renumbered", len(links), len(missing))
        moved, lost, more = builds.find(dr4, set(links.values()), "dr3_neighbourhood")
        passes += more
        missing = (missing - set(links)) | {dr3 for dr3, dr4 in links.items() if dr4 in lost}

        def keyed(table: pa.Table | None, numbers: list[int], how: str) -> pa.Table | None:
            if table is None:
                return None
            table = table.add_column(0, "found_by", pa.array([how] * table.num_rows, pa.string()))
            return table.add_column(0, "candidate_source_id", pa.array(numbers, pa.int64()))

        by_dr4 = {dr4: dr3 for dr3, dr4 in links.items()}
        parts = [t for t in (
            keyed(direct, direct["source_id"].to_pylist() if direct else [], "source_id"),
            keyed(moved, [by_dr4[s] for s in moved["source_id"].to_pylist()] if moved else [],
                  "dr3_neighbourhood"),
        ) if t is not None]
        hosts = pa.concat_tables(parts).sort_by("candidate_source_id")
        keys = hosts["candidate_source_id"].to_numpy()
        if len(np.unique(keys)) != len(keys):
            raise IngestError("a candidate source was found twice")

        # The DR3 source of each unlinked host's own number, and whom the links give it to.
        unlinked = set(pc.filter(hosts["source_id"], pc.is_null(hosts["dr3_source_id"])).to_pylist())
        dr3 = builds.tiles_of(f"{DR3_ROOT}/{HOST_DR3_BUILD}", ["source_id", *HOST_DR3_COLUMNS])
        same, _, dr3_passes = builds.find(dr3, unlinked, "same_number_dr3")
        same_ids = set(same["source_id"].to_pylist()) if same is not None else set()
        given = builds.renumbered(same_ids)
        hosts = with_same_number(hosts, same, given)
        log.info("hosts: %d have no DR3 counterpart; DR3 has a source of the same number for %d, "
                 "%d of which DR4 renumbered", len(unlinked), len(same_ids), len(given))
        if missing:
            log.warning("%d candidate sources weren't found in the DR4 build: %s", len(missing),
                        sorted(missing)[:10])
        return hosts, {"build": HOST_BUILD, "links_build": HOST_LINKS_BUILD,
                       "sources": len(numbers), "found": hosts.num_rows,
                       "outside_their_pixel": sum(p["found"] for p in passes if p["ring"] > 0),
                       "renumbered": {str(dr3): dr4 for dr3, dr4 in sorted(links.items())},
                       "missing": sorted(missing), "passes": passes,
                       "same_number_dr3": {"build": HOST_DR3_BUILD, "unlinked": len(unlinked),
                                           "found": len(same_ids), "renumbered": len(given),
                                           "passes": dr3_passes}}


# --- Loading -------------------------------------------------------------------------------

def pg_type(arrow: pa.DataType, where: str) -> str:
    if pa.types.is_list(arrow) or pa.types.is_large_list(arrow):
        return pg_type(arrow.value_type, where) + "[]"
    try:
        return ARROW_PG_TYPES[str(arrow)]
    except KeyError:
        raise IngestError(f"{where} is {arrow}, which has no PostgreSQL type here yet") from None


def esa_columns(table: pa.Table, name: str) -> list[Column]:
    """A table's columns, typed from its Arrow schema and documented from its VOTable."""
    votable = (table.schema.metadata or {}).get(VOTABLE_KEY)
    if votable is None:
        raise IngestError(f"{name} carries no VOTable ({VOTABLE_KEY.decode()})")
    fields = {f.name: f for f in parse_fields(votable, name)}
    if clash := RESERVED_COLUMNS & set(table.column_names):
        raise IngestError(f"{name} has columns the loader reserves: {sorted(clash)}")
    columns = []
    for ordinal, field in enumerate(table.schema, start=1):
        doc = fields.get(field.name)
        columns.append(Column(
            name=field.name, ordinal=ordinal,
            upstream_datatype=(doc.datatype + (f"[{doc.arraysize}]" if doc.arraysize and
                                               doc.datatype != "char" else "")
                               if doc else str(field.type)),
            pg_type=pg_type(field.type, f"{name}.{field.name}"),
            unit=doc.unit if doc else None, ucd=doc.ucd if doc else None,
            description=doc.description if doc else None, documented=doc is not None,
        ))
    return columns


def host_columns(table: pa.Table) -> list[Column]:
    docs = {n: (u, d) for n, u, d in HOST_KEYS + CORE_COLUMNS + COMPANION_COLUMNS
            + HOST_SAME_NUMBER}
    return [Column(name=f.name, ordinal=i, upstream_datatype=str(f.type),
                   pg_type=pg_type(f.type, f"{HOSTS}.{f.name}"), unit=docs[f.name][0],
                   ucd=None, description=docs[f.name][1], documented=True)
            for i, f in enumerate(table.schema, start=1)]


def rows_of(table: pa.Table) -> Iterable[tuple[Any, ...]]:
    """A table's rows as tuples, with ESA's empty strings as nulls."""
    text = [pa.types.is_string(f.type) for f in table.schema]
    for batch in table.to_batches(max_chunksize=4096):
        columns = [c.to_pylist() for c in batch.columns]
        for i in range(batch.num_rows):
            yield tuple(None if is_text and c[i] == "" else c[i]
                        for c, is_text in zip(columns, text))


def load_arrow(conn: psycopg.Connection, schema: str, physical: str, columns: list[Column],
               table: pa.Table, *, unique: tuple[str, ...] = (),
               indexed: tuple[str, ...] = ()) -> int:
    """Create schema.physical and copy an Arrow table into it, as load_csv does a CSV: a
    source_row numbering the rows in their order, then the columns."""
    target = sql.Identifier(schema, physical)
    log.info("loading %s.%s", schema, physical)
    conn.execute(sql.SQL("drop table if exists {}").format(target))
    definitions = [sql.SQL("source_row integer generated always as identity primary key")]
    definitions += [sql.SQL("{} {}").format(sql.Identifier(c.name), sql.SQL(c.pg_type))
                    for c in columns]
    conn.execute(sql.SQL("create table {} ({})").format(target, sql.SQL(", ").join(definitions)))
    copy = sql.SQL("copy {} ({}) from stdin").format(
        target, sql.SQL(", ").join(sql.Identifier(c.name) for c in columns))
    with conn.cursor() as cur, cur.copy(copy) as pipe:
        for row in rows_of(table):
            pipe.write_row(row)
    for column in unique:
        conn.execute(sql.SQL("create unique index on {} ({})").format(
            target, sql.Identifier(column)))
    for column in indexed:
        if column not in unique:
            conn.execute(sql.SQL("create index on {} ({})").format(
                target, sql.Identifier(column)))
    conn.execute(sql.SQL("analyze {}").format(target))
    (count,) = conn.execute(sql.SQL("select count(*) from {}").format(target)).fetchone()
    return count
