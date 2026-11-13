"""NASA Exoplanet Archive: confirmed planets, every published solution, and host stars.

Tables loaded:
  ps            one row per planet per published solution; default_flag = 1 marks the
                archive's default solution. Each row traces to a single reference.
  pscomppars    one row per planet, with each column filled from whichever reference
                had it. Values in one row can come from different papers.
  stellarhosts  one row per host star per published stellar solution.

The archive has no numbered releases and updates continuously, so each run takes a
dated snapshot. Columns keep the archive's names and types. Every uncertainty column
is kept as published: err1 is the upper error, err2 the lower error (negative), and
lim flags an upper (1) or lower (-1) limit. The *str columns keep the values as
originally reported, with their original precision.
"""

from __future__ import annotations

import csv
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import psycopg
from psycopg import sql

from .. import releases
from ..config import Config
from ..downloads import DownloadedFile, http_client, tap_count, tap_sync
from ..pgload import load_csv
from ..pipeline import LoadedTable, Snapshot, content_sha256, downloaded_snapshot
from ..releases import Column, IngestError
from ..votable import Field, read_fields

log = logging.getLogger(__name__)

TAP_URL = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
# The archive's published schema. pscomppars returns hundreds of columns it leaves
# out, so column types come from each query's own VOTable header (<table>.fields.vot)
# and this file fills in units and descriptions where the header lacks them.
METADATA_FILE = "tap_schema_columns.csv"


@dataclass(frozen=True)
class TableSpec:
    name: str
    unique: tuple[str, ...] = ()
    indexed: tuple[str, ...] = ()


TABLES = (
    TableSpec("ps", indexed=("pl_name", "hostname", "gaia_dr3_id", "tic_id")),
    TableSpec("pscomppars", unique=("pl_name",), indexed=("hostname", "gaia_dr3_id", "tic_id")),
    TableSpec("stellarhosts", indexed=("hostname", "gaia_dr3_id", "tic_id")),
)


@dataclass(frozen=True)
class NasaExoplanetArchive:
    catalog: releases.CatalogInfo = releases.CatalogInfo(
        id="nasa-exoplanet-archive",
        name="NASA Exoplanet Archive",
        provider="NASA Exoplanet Science Institute, Caltech/IPAC",
        hosting_tier="hosted",
        description="Confirmed exoplanets, their published parameter solutions, and host stars.",
        homepage_url="https://exoplanetarchive.ipac.caltech.edu/",
        citation=(
            "This research has made use of the NASA Exoplanet Archive, which is operated by the "
            "California Institute of Technology, under contract with the National Aeronautics "
            "and Space Administration under the Exoplanet Exploration Program."
        ),
    )
    pg_schema: str = "nea"
    schema_version: int = 1

    def snapshot(self, cfg: Config, conn: psycopg.Connection, *, release: str | None,
                 refresh: bool) -> Snapshot:
        identifier = release or datetime.now(UTC).date().isoformat()
        workdir = cfg.data_dir / "downloads" / self.catalog.id / identifier
        files, extra = downloaded_snapshot(workdir, refresh, _download)
        return Snapshot(
            release_identifier=identifier,
            content_sha256=content_sha256(files),
            source_url=TAP_URL,
            retrieved_at=max(f.retrieved_at for f in files),
            files=files,
            metadata={"upstream_counts": extra["upstream_counts"]},
        )

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        workdir = snapshot.files[0].path.parent
        metadata = _read_column_metadata(workdir / METADATA_FILE)
        # Plan every table before creating any, so a schema surprise fails fast.
        plans = {
            t.name: _plan_columns(
                t.name,
                _read_header(workdir / f"{t.name}.csv"),
                read_fields(workdir / f"{t.name}.fields.vot"),
                metadata.get(t.name, {}),
            )
            for t in TABLES
        }
        for table, columns in plans.items():
            if n := sum(not c.documented for c in columns):
                log.info("%s: %d of %d columns are missing from the archive's TAP_SCHEMA",
                         table, n, len(columns))

        loaded = []
        for spec in TABLES:
            physical = f"{spec.name}_{suffix}"
            count = load_csv(conn, self.pg_schema, physical, plans[spec.name],
                             workdir / f"{spec.name}.csv",
                             unique=spec.unique, indexed=spec.indexed)
            loaded.append(LoadedTable(spec.name, physical, plans[spec.name], count,
                                      source_file=f"{spec.name}.csv"))
        return loaded

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        problems = []
        upstream = snapshot.metadata["upstream_counts"]
        for t in tables:
            if t.row_count != upstream[t.name]:
                problems.append(f"{t.name} loaded {t.row_count:,} rows but the archive "
                                f"reported {upstream[t.name]:,}")

        # Every planet must have exactly one default solution, and every default
        # solution must belong to a planet in the composite table.
        physical = {t.name: t.physical for t in tables}
        (mismatched,) = conn.execute(sql.SQL(
            """
            select count(*) from (
                select pl_name, count(*) as n from {ps} where default_flag = 1 group by pl_name
            ) d
            full join {comp} c using (pl_name)
            where d.n is distinct from 1 or c.pl_name is null
            """
        ).format(ps=sql.Identifier(self.pg_schema, physical["ps"]),
                 comp=sql.Identifier(self.pg_schema, physical["pscomppars"]))).fetchone()
        if mismatched:
            problems.append(f"{mismatched} planets lack exactly one default solution in ps "
                            "matching pscomppars")
        return problems


JOB = NasaExoplanetArchive()


def _download(workdir: Path) -> tuple[list[DownloadedFile], dict]:
    table_list = ", ".join(f"'{t.name}'" for t in TABLES)
    with http_client() as client:
        files = [tap_sync(
            client, TAP_URL,
            "select table_name, column_name, datatype, unit, ucd, description"
            f" from TAP_SCHEMA.columns where table_name in ({table_list})"
            " order by table_name, column_name",
            workdir / METADATA_FILE,
        )]
        upstream_counts = {}
        for spec in TABLES:
            files.append(tap_sync(client, TAP_URL, f"select top 0 * from {spec.name}",
                                  workdir / f"{spec.name}.fields.vot", fmt="votable"))
            upstream_counts[spec.name] = tap_count(client, TAP_URL, spec.name)
            files.append(tap_sync(client, TAP_URL, f"select * from {spec.name}",
                                  workdir / f"{spec.name}.csv"))
    return files, {"upstream_counts": upstream_counts}


def _read_column_metadata(path: Path) -> dict[str, dict[str, dict[str, str]]]:
    metadata: dict[str, dict[str, dict[str, str]]] = {}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            metadata.setdefault(row["table_name"], {})[row["column_name"]] = row
    return metadata


def _read_header(path: Path) -> list[str]:
    with open(path, newline="", encoding="utf-8") as f:
        return next(csv.reader(f))


def _plan_columns(table: str, header: list[str], fields: list[Field],
                  tap_schema: dict[str, dict[str, str]]) -> list[Column]:
    """Type each CSV column from the VOTable header, filling gaps from TAP_SCHEMA."""
    if len(set(header)) != len(header):
        raise IngestError(f"{table} has duplicate column names in its header.")
    declared = [f.name for f in fields]
    if header != declared:
        raise IngestError(
            f"{table}: the CSV columns don't match the VOTable declaration. Only in the CSV: "
            f"{sorted(set(header) - set(declared)) or 'none'}. Only in the VOTable: "
            f"{sorted(set(declared) - set(header)) or 'none'}."
        )
    if absent := sorted(set(tap_schema) - set(header)):
        raise IngestError(f"{table}: TAP_SCHEMA lists columns the query didn't return: {absent}")

    columns = []
    for ordinal, field in enumerate(fields, start=1):
        pg_type = field.pg_type()
        if pg_type is None:
            raise IngestError(
                f"{table}.{field.name} has type {field.datatype!r} "
                f"(arraysize {field.arraysize!r}), which has no lossless mapping yet."
            )
        published = tap_schema.get(field.name, {})
        if published and published["datatype"] != field.datatype:
            raise IngestError(
                f"{table}.{field.name} is {field.datatype!r} in the query result but "
                f"{published['datatype']!r} in TAP_SCHEMA."
            )
        if published.get("unit") and field.unit and published["unit"] != field.unit:
            raise IngestError(
                f"{table}.{field.name} has unit {field.unit!r} in the query result but "
                f"{published['unit']!r} in TAP_SCHEMA."
            )
        columns.append(Column(
            name=field.name,
            ordinal=ordinal,
            upstream_datatype=field.datatype,
            pg_type=pg_type,
            unit=field.unit or published.get("unit") or None,
            ucd=field.ucd or published.get("ucd") or None,
            description=field.description or published.get("description") or None,
            documented=bool(published),
        ))
    return columns
