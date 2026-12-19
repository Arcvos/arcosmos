"""Registers a published build of a Gaia subset as a catalog release.

The subsets' rows live on R2 as Parquet tiles (gaia_tiles.py for DR3, gaia_dr4.py for DR4),
not in PostgreSQL. The API still needs each catalog in PostgreSQL to describe it: its name,
license and citation for every response that draws on it, and its columns for
`GET /catalogs/{id}`. This reads a build's metadata.json and records the catalog, a release
for the build, and the columns' documentation. It loads no rows.

DR4 is one catalog, gaia-dr4, over two builds of the same name: the core tiles (table
gaia_source) and their companion of astrophysical parameters (table astrophysical_parameters).
The DR3-to-DR4 links build is recorded with the release.

A build is registered once. Registering another makes it the active release; the API reads
the builds named in api/src/v1/gaia-sources.ts, so change those with it.
"""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from . import gaia_dr4, gaia_tiles, releases
from .config import Config, ingest_version
from .db import connect, require_migrated
from .rawstore import R2RawStore
from .releases import CatalogInfo, Column, IngestError
from .sources.cds_catalogs import GAIA_ACKNOWLEDGEMENT

log = logging.getLogger(__name__)

LICENSE = "CC BY-NC 3.0 IGO; commercial use needs ESA's authorisation"
MISSION_PAPER = ("Gaia Collaboration, Prusti T. et al. 2016, A&A 595, A1 "
                 "(2016A&A...595A...1G)")


@dataclass(frozen=True)
class Table:
    root: str                     # the build's prefix, without the build name
    name: str                     # the table its columns are documented as
    skip: frozenset[str]          # columns that aren't Gaia's (a sort key) or repeat the core's


@dataclass(frozen=True)
class GaiaRelease:
    catalog: CatalogInfo
    tables: tuple[Table, ...]
    doubles: frozenset[str]
    types: dict[str, tuple[str, str]] = field(default_factory=dict)  # Gaia's type, ours
    links_root: str | None = None


DR3 = GaiaRelease(
    catalog=CatalogInfo(
        id="gaia-dr3",
        name="Gaia DR3",
        provider="ESA, Gaia Data Processing and Analysis Consortium (DPAC)",
        hosting_tier="subset",
        description=(
            "Every source of Gaia Data Release 3, 1.81 billion, in 32 of its columns: position, "
            "parallax and proper motion with their errors and correlations, G, BP and RP "
            "magnitudes, radial velocity and astrometric quality. Positions are at epoch J2016.0."
        ),
        homepage_url="https://www.cosmos.esa.int/web/gaia/dr3",
        license=LICENSE,
        citation=(
            f"{MISSION_PAPER}; Gaia Collaboration, Vallenari A. et al. 2023, A&A 674, A1 "
            f"(2023A&A...674A...1G). {GAIA_ACKNOWLEDGEMENT}"
        ),
    ),
    tables=(Table(gaia_tiles.OUTPUT_ROOT, "gaia_source", frozenset({"_healpix_29"})),),
    doubles=frozenset({"ra", "dec", "parallax", "pmra", "pmdec"}),
    types={"source_id": ("long", "bigint"), "astrometric_params_solved": ("short", "smallint")},
)

_TEXT = ("char", "text")
_BOOL = ("boolean", "boolean")
DR4 = GaiaRelease(
    catalog=CatalogInfo(
        id="gaia-dr4",
        name="Gaia DR4",
        provider="ESA, Gaia Data Processing and Analysis Consortium (DPAC)",
        hosting_tier="subset",
        description=(
            "Every source of Gaia Data Release 4's main catalogue (gaia_source), 2.0 billion, in "
            "43 of its columns: position, parallax and proper motion with their errors and "
            "correlations, ESA's parallax zero-point, G, BP and RP magnitudes, radial velocity, "
            "the modules each value came from, and ESA's reliability flags. With them, "
            "astrophysical parameters from ap_xp (GSP-Phot and FLAME temperatures, gravities, "
            "metallicities, distances, extinctions, radii, luminosities, masses and ages, with "
            "their 16th and 84th percentiles), class probabilities, and membership of ESA's "
            "quasar and galaxy candidate tables. Positions are at epoch J2017.5."
        ),
        homepage_url="https://www.cosmos.esa.int/web/gaia/dr4",
        license=LICENSE,
        citation=(
            f"{MISSION_PAPER}; Gaia Collaboration, Brown A. & Vallenari A. 2026, Gaia Data "
            f"Release 4: content and properties (submitted). {GAIA_ACKNOWLEDGEMENT}"
        ),
    ),
    tables=(
        Table(gaia_dr4.CORE_ROOT, "gaia_source", frozenset({"_healpix_29"})),
        Table(gaia_dr4.COMPANION_ROOT, "astrophysical_parameters", frozenset({"source_id"})),
    ),
    doubles=frozenset({"ra", "dec", "parallax", "pmra", "pmdec", "ref_epoch",
                       "tentative_parallax_bias"}),
    types={
        "source_id": ("long", "bigint"), "dr3_source_id": ("long", "bigint"),
        "astrometric_params": ("short", "smallint"),
        **{c: _TEXT for c in ("astrometry_origin", "g_photometry_origin", "colour_origin",
                              "radial_velocity_origin", "phot_variable_flag", "ap_origin",
                              "extinction_origin", "libname_gspphot", "flags_flame",
                              "flags_espucd", "spectraltype_espels",
                              "flags_espels_spectraltype")},
        **{c: _BOOL for c in ("unreliable_astrometry", "unreliable_g_photometry",
                              "in_qso_candidates", "in_galaxy_candidates")},
    },
    links_root=gaia_dr4.LINKS_ROOT,
)
RELEASES = {"dr3": DR3, "dr4": DR4}


def _column(spec: GaiaRelease, ordinal: int, column: dict[str, Any]) -> Column:
    name = column["name"]
    upstream, pg_type = spec.types.get(name) or (("double", "double precision")
                                                 if name in spec.doubles else ("float", "real"))
    return Column(name=name, ordinal=ordinal, upstream_datatype=upstream, pg_type=pg_type,
                  unit=column.get("unit"), ucd=None, description=column.get("description"),
                  documented=True)


def _metadata(store: R2RawStore, prefix: str) -> tuple[dict[str, Any], bytes]:
    try:
        body = store.client.get_object(Bucket=store.bucket, Key=f"{prefix}/metadata.json")["Body"].read()
    except store.client.exceptions.NoSuchKey:
        raise IngestError(f"No published build at {prefix} (it has no metadata.json).") from None
    metadata = json.loads(body)
    if metadata.get("status") != "complete":
        raise IngestError(f"Build {prefix} is {metadata.get('status')!r}, not complete: a partial "
                          f"build holds only some tiles and isn't served.")
    return metadata, body


def register(cfg: Config, *, build: str, release: str = "dr3",
             links: str | None = None) -> dict[str, Any]:
    if cfg.r2 is None:
        raise IngestError("Registering a Gaia build needs the R2 settings in ingest/.env.")
    spec = RELEASES.get(release)
    if spec is None:
        raise IngestError(f"Unknown Gaia release {release!r}: use one of {', '.join(RELEASES)}.")
    if links is not None and spec.links_root is None:
        raise IngestError(f"Gaia {release.upper()} has no links build.")
    store = R2RawStore(cfg.r2, cfg.data_dir)
    builds = [(table, *_metadata(store, f"{table.root}/{build}")) for table in spec.tables]
    links_meta = _metadata(store, f"{spec.links_root}/{links}")[0] if links else None
    core, core_body = builds[0][1], builds[0][2]
    if any(m["rows"] != core["rows"] for _, m, _ in builds):
        raise IngestError("The builds of this release don't hold the same rows.")
    identifier = f"{release}-{build}"
    digest = hashlib.sha256(b"".join(body for _, _, body in builds)).hexdigest()

    with connect(cfg.database_url, work_mem=cfg.work_mem) as conn:
        require_migrated(conn, cfg.migrations_dir)
        releases.upsert_catalog(conn, spec.catalog)
        releases.lock_catalog(conn, spec.catalog.id)
        existing = releases.release_by_identifier(conn, spec.catalog.id, identifier)
        if existing and existing["status"] == "active":
            log.info("release %s of %s is already active", identifier, spec.catalog.id)
            return {"release": identifier, "registered": False, "rows": core["rows"]}
        run_id = releases.start_run(conn, spec.catalog.id, ingest_version(),
                                    {"build": build, "links": links})
        try:
            with releases.publishing(conn, run_id):
                if existing:
                    releases.delete_release(conn, existing["id"])
                source = core.get("source", {})
                release_id = releases.create_release(
                    conn, catalog_id=spec.catalog.id, release_identifier=identifier,
                    source_url=source.get("catalog") or f"{gaia_dr4.CDN}/{gaia_dr4.ROOT}/",
                    retrieved_at=datetime.fromisoformat(core["built_at"]),
                    content_sha256=digest, schema_version=1,
                    ingest_version=core["ingest_version"],
                    metadata={"build": build, "epoch": core["epoch"], "frame": core["frame"],
                              "builds": {t.name: {"prefix": f"{t.root}/{build}",
                                                  "tiles": len(m["tiles"]), "bytes": m["bytes"],
                                                  "layout_fingerprint": m["layout_fingerprint"]}
                                         for t, m, _ in builds},
                              **({"links": {"prefix": f"{spec.links_root}/{links}",
                                            "rows": links_meta["rows"],
                                            "counts": links_meta["counts"]}}
                                 if links_meta else {})})
                ordinal = 0
                for table, metadata, _ in builds:
                    columns = []
                    for c in metadata["columns"]:
                        if c["name"] in table.skip:
                            continue
                        ordinal += 1
                        columns.append(_column(spec, ordinal, c))
                    releases.record_columns(conn, release_id, table.name, columns)
                releases.set_row_counts(conn, release_id,
                                        {t.name: m["rows"] for t, m, _ in builds})
                conn.execute("update catalog_releases set status = 'superseded'"
                             " where catalog_id = %s and status = 'active'", (spec.catalog.id,))
                conn.execute("update catalog_releases set status = 'active', activated_at = now()"
                             " where id = %s", (release_id,))
            releases.finish_run(conn, run_id, "succeeded", release_id=release_id)
        except BaseException as exc:
            releases.finish_run(conn, run_id, "failed", error=f"{type(exc).__name__}: {exc}")
            raise
    log.info("release %s of %s is active: %s rows", identifier, spec.catalog.id,
             f"{core['rows']:,}")
    return {"release": identifier, "registered": True, "rows": core["rows"],
            "columns": ordinal}
