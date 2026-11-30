"""Registers a published build of the Gaia DR3 subset as a catalog release.

The subset's rows live on R2 as HATS Parquet tiles (gaia_tiles.py), not in PostgreSQL. The
API still needs the catalog in PostgreSQL to describe it: its name and citation for every
response that draws on it, and its columns for `GET /catalogs/gaia-dr3`. This reads a
build's metadata.json and records the catalog, a release for the build, and the columns'
documentation. It loads no rows.

A build is registered once. Registering another makes it the active release; the API reads
the build named in api/src/v1/gaia-sources.ts, so change that with it.
"""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime
from typing import Any

from . import releases
from .config import Config, ingest_version
from .db import connect, require_migrated
from .gaia_tiles import OUTPUT_ROOT
from .rawstore import R2RawStore
from .releases import CatalogInfo, Column, IngestError
from .sources.cds_catalogs import GAIA_ACKNOWLEDGEMENT

log = logging.getLogger(__name__)

CATALOG = CatalogInfo(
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
    citation=(
        "Gaia Collaboration, Prusti T. et al. 2016, A&A 595, A1 (2016A&A...595A...1G); Gaia "
        "Collaboration, Vallenari A. et al. 2023, A&A 674, A1 (2023A&A...674A...1G). "
        f"{GAIA_ACKNOWLEDGEMENT}"
    ),
)
TABLE = "gaia_source"
# Our sort key, not a Gaia column.
INTERNAL_COLUMNS = {"_healpix_29"}
# Gaia's own datatypes (the archive's gaia_source table), and ours for each.
DOUBLES = {"ra", "dec", "parallax", "pmra", "pmdec"}
TYPES = {"source_id": ("long", "bigint"), "astrometric_params_solved": ("short", "smallint")}


def _column(ordinal: int, column: dict[str, Any]) -> Column:
    name = column["name"]
    upstream, pg_type = TYPES.get(name) or (("double", "double precision") if name in DOUBLES
                                             else ("float", "real"))
    return Column(name=name, ordinal=ordinal, upstream_datatype=upstream, pg_type=pg_type,
                  unit=column.get("unit"), ucd=None, description=column.get("description"),
                  documented=True)


def register(cfg: Config, *, build: str) -> dict[str, Any]:
    if cfg.r2 is None:
        raise IngestError("Registering a Gaia build needs the R2 settings in ingest/.env.")
    store = R2RawStore(cfg.r2, cfg.data_dir)
    prefix = f"{OUTPUT_ROOT}/{build}"
    try:
        body = store.client.get_object(Bucket=store.bucket, Key=f"{prefix}/metadata.json")["Body"].read()
    except store.client.exceptions.NoSuchKey:
        raise IngestError(f"No published build at {prefix} (it has no metadata.json).") from None
    metadata = json.loads(body)
    if metadata.get("status") != "complete":
        raise IngestError(f"Build {build} is {metadata.get('status')!r}, not complete: a partial "
                          f"build holds only some tiles and isn't served.")
    identifier = f"dr3-{build}"
    columns = [_column(i, c) for i, c in enumerate(
        (c for c in metadata["columns"] if c["name"] not in INTERNAL_COLUMNS), start=1)]

    with connect(cfg.database_url) as conn:
        require_migrated(conn, cfg.migrations_dir)
        releases.upsert_catalog(conn, CATALOG)
        releases.lock_catalog(conn, CATALOG.id)
        existing = releases.release_by_identifier(conn, CATALOG.id, identifier)
        if existing and existing["status"] == "active":
            log.info("release %s of %s is already active", identifier, CATALOG.id)
            return {"release": identifier, "registered": False, "rows": metadata["rows"]}
        run_id = releases.start_run(conn, CATALOG.id, ingest_version(), {"build": build})
        try:
            with conn.transaction():
                if existing:
                    releases.delete_release(conn, existing["id"])
                release_id = releases.create_release(
                    conn, catalog_id=CATALOG.id, release_identifier=identifier,
                    source_url=metadata["source"]["catalog"],
                    retrieved_at=datetime.fromisoformat(metadata["built_at"]),
                    content_sha256=hashlib.sha256(body).hexdigest(), schema_version=1,
                    ingest_version=metadata["ingest_version"],
                    metadata={"build": build, "prefix": prefix, "epoch": metadata["epoch"],
                              "frame": metadata["frame"], "tiles": len(metadata["tiles"]),
                              "bytes": metadata["bytes"],
                              "layout_fingerprint": metadata["layout_fingerprint"]})
                releases.record_columns(conn, release_id, TABLE, columns)
                releases.set_row_counts(conn, release_id, {TABLE: metadata["rows"]})
                conn.execute("update catalog_releases set status = 'superseded'"
                             " where catalog_id = %s and status = 'active'", (CATALOG.id,))
                conn.execute("update catalog_releases set status = 'active', activated_at = now()"
                             " where id = %s", (release_id,))
            releases.finish_run(conn, run_id, "succeeded", release_id=release_id)
        except BaseException as exc:
            releases.finish_run(conn, run_id, "failed", error=f"{type(exc).__name__}: {exc}")
            raise
    log.info("release %s of %s is active: %s=%s", identifier, CATALOG.id, TABLE,
             f"{metadata['rows']:,}")
    return {"release": identifier, "registered": True, "rows": metadata["rows"],
            "columns": len(columns)}
