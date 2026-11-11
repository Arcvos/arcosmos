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
import hashlib
import json
import logging
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import psycopg
from psycopg import sql

from .. import releases
from ..config import Config, ingest_version
from ..db import connect, require_migrated
from ..downloads import http_client, sha256_file, tap_count, tap_sync
from ..rawstore import open_raw_store
from ..releases import Column, IngestError, ReleaseFile
from ..votable import Field, read_fields

log = logging.getLogger(__name__)

CATALOG = releases.CatalogInfo(
    id="nasa-exoplanet-archive",
    name="NASA Exoplanet Archive",
    provider="NASA Exoplanet Science Institute, Caltech/IPAC",
    hosting_tier="hosted",
    description="Confirmed exoplanets, their published parameter solutions, and host stars.",
    homepage_url="https://exoplanetarchive.ipac.caltech.edu/",
    citation=(
        "This research has made use of the NASA Exoplanet Archive, which is operated by the "
        "California Institute of Technology, under contract with the National Aeronautics and "
        "Space Administration under the Exoplanet Exploration Program."
    ),
)

TAP_URL = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
PG_SCHEMA = "nea"
SCHEMA_VERSION = 1
# The archive's published schema. pscomppars returns hundreds of columns it leaves
# out, so column types come from each query's own VOTable header (<table>.fields.vot)
# and this file fills in units and descriptions where the header lacks them.
METADATA_FILE = "tap_schema_columns.csv"
MANIFEST_FILE = "manifest.json"

# Columns this loader adds to every table and view.
RESERVED_COLUMNS = {"source_row", "catalog_release_id"}
# Refuse to publish a snapshot that lost more than this share of any table's rows.
MAX_SHRINK = 0.05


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


def run(cfg: Config, *, release: str | None = None, refresh: bool = False,
        allow_shrink: bool = False) -> None:
    release_identifier = release or datetime.now(UTC).date().isoformat()
    suffix = _table_suffix(release_identifier)
    workdir = cfg.data_dir / "downloads" / CATALOG.id / release_identifier
    version = ingest_version()

    with connect(cfg.database_url) as conn:
        require_migrated(conn, cfg.migrations_dir)
        releases.lock_catalog(conn, CATALOG.id)
        releases.upsert_catalog(conn, CATALOG)
        run_id = releases.start_run(conn, CATALOG.id, version, {"release": release_identifier})
        release_id: int | None = None
        try:
            store = open_raw_store(cfg)
            manifest = _download_snapshot(workdir, refresh)
            content_sha256 = _content_sha256(manifest["files"])

            active = releases.active_release(conn, CATALOG.id)
            if active and active["content_sha256"] == content_sha256:
                log.info("archive unchanged since release %s; nothing to load",
                         active["release_identifier"])
                releases.finish_run(conn, run_id, "skipped", release_id=active["id"],
                                    details={"reason": "unchanged"})
                return

            existing = releases.release_by_identifier(conn, CATALOG.id, release_identifier)
            if existing:
                if existing["status"] in ("active", "superseded"):
                    raise IngestError(
                        f"Release {release_identifier} was already published with different "
                        "content. Pass --release with a new identifier."
                    )
                log.info("discarding unfinished attempt at release %s", release_identifier)
                releases.delete_release(conn, existing["id"])

            release_id = releases.create_release(
                conn,
                catalog_id=CATALOG.id,
                release_identifier=release_identifier,
                source_url=TAP_URL,
                retrieved_at=datetime.fromisoformat(manifest["retrieved_at"]),
                content_sha256=content_sha256,
                schema_version=SCHEMA_VERSION,
                ingest_version=version,
                metadata={"upstream_counts": manifest["upstream_counts"]},
            )

            # Retain the raw files before loading anything, so every release can be rebuilt.
            stored = {
                f["name"]: store.put_gzipped(
                    f"raw/{CATALOG.id}/{release_identifier}/{f['name']}.gz",
                    workdir / f["name"], f["sha256"],
                )
                for f in manifest["files"]
            }

            metadata = _read_column_metadata(workdir / METADATA_FILE)
            plans = {
                t.name: _plan_columns(
                    t.name,
                    _read_header(workdir / f"{t.name}.csv"),
                    read_fields(workdir / f"{t.name}.fields.vot"),
                    metadata.get(t.name, {}),
                )
                for t in TABLES
            }
            undocumented = {
                table: sum(not c.documented for c in columns)
                for table, columns in plans.items()
            }
            for table, n in undocumented.items():
                if n:
                    log.info("%s: %d of %d columns are missing from the archive's TAP_SCHEMA",
                             table, n, len(plans[table]))

            conn.execute(sql.SQL("create schema if not exists {}").format(
                sql.Identifier(PG_SCHEMA)))
            physical = {t.name: f"{t.name}_{suffix}" for t in TABLES}
            counts = {}
            for spec in TABLES:
                counts[spec.name] = _load_table(
                    conn, spec, physical[spec.name], plans[spec.name],
                    workdir / f"{spec.name}.csv",
                )

            previous_counts = active["row_counts"] if active else {}
            problems = _validate(conn, physical, counts, manifest["upstream_counts"],
                                 previous_counts, allow_shrink)
            if problems:
                raise IngestError("Validation failed: " + "; ".join(problems))

            file_rows = {f"{table}.csv": n for table, n in counts.items()}
            file_rows |= {f"{table}.fields.vot": 0 for table in counts}
            file_rows[METADATA_FILE] = sum(len(v) for v in metadata.values())
            with conn.transaction():
                for spec in TABLES:
                    releases.record_columns(conn, release_id, spec.name, plans[spec.name])
                releases.record_files(conn, release_id, [
                    ReleaseFile(
                        name=f["name"],
                        storage_uri=stored[f["name"]].uri,
                        source_url=f["source_url"],
                        sha256=f["sha256"],
                        bytes=f["bytes"],
                        stored_bytes=stored[f["name"]].stored_bytes,
                        row_count=file_rows[f["name"]],
                        retrieved_at=datetime.fromisoformat(f["retrieved_at"]),
                    )
                    for f in manifest["files"]
                ])
                releases.set_row_counts(conn, release_id, counts)

            _publish(conn, release_id, physical)
            releases.finish_run(conn, run_id, "succeeded", release_id=release_id,
                                details={"row_counts": counts,
                                         "undocumented_columns": undocumented})
            log.info("release %s of %s is active: %s", release_identifier, CATALOG.id,
                     ", ".join(f"{k}={v:,}" for k, v in counts.items()))
        except BaseException as exc:
            _record_failure(conn, run_id, release_id, exc)
            raise


def _record_failure(conn: psycopg.Connection, run_id: int, release_id: int | None,
                    exc: BaseException) -> None:
    # Best effort: if the connection itself is gone, keep the original error visible.
    try:
        if release_id is not None:
            releases.set_release_status(conn, release_id, "failed")
        releases.finish_run(conn, run_id, "failed", error=f"{type(exc).__name__}: {exc}")
    except Exception:
        log.exception("could not record the failed run")


def _table_suffix(release_identifier: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]", "", release_identifier.lower())
    if not cleaned or len(cleaned) > 40:
        raise IngestError(f"Release identifier {release_identifier!r} can't name a table.")
    return f"r{cleaned}"


def _download_snapshot(workdir: Path, refresh: bool) -> dict:
    """Download the snapshot once per release; reruns reuse it after re-checking hashes."""
    manifest_path = workdir / MANIFEST_FILE
    if manifest_path.exists() and not refresh:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for f in manifest["files"]:
            if sha256_file(workdir / f["name"]) != f["sha256"]:
                raise IngestError(
                    f"Cached {f['name']} no longer matches its checksum. Rerun with --refresh."
                )
        log.info("reusing snapshot downloaded at %s", manifest["retrieved_at"])
        return manifest

    workdir.mkdir(parents=True, exist_ok=True)
    manifest_path.unlink(missing_ok=True)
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

    manifest = {
        "retrieved_at": max(f.retrieved_at for f in files),
        "files": [f.to_json() for f in files],
        "upstream_counts": upstream_counts,
    }
    part = manifest_path.with_name(MANIFEST_FILE + ".part")
    part.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    part.replace(manifest_path)
    return manifest


def _content_sha256(files: list[dict]) -> str:
    lines = sorted(f"{f['name']} {f['sha256']}" for f in files)
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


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
    if clash := RESERVED_COLUMNS & set(header):
        raise IngestError(f"{table} has columns this loader reserves: {sorted(clash)}")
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


def _load_table(conn: psycopg.Connection, spec: TableSpec, physical: str,
                columns: list[Column], csv_path: Path) -> int:
    table = sql.Identifier(PG_SCHEMA, physical)
    log.info("loading %s.%s", PG_SCHEMA, physical)

    conn.execute(sql.SQL("drop table if exists {}").format(table))
    # source_row is the row's 1-based position in the raw CSV, so any value can be
    # traced back to the exact line of the retained file.
    definitions = [sql.SQL("source_row integer generated always as identity primary key")]
    definitions += [
        sql.SQL("{} {}").format(sql.Identifier(c.name), sql.SQL(c.pg_type)) for c in columns
    ]
    conn.execute(sql.SQL("create table {} ({})").format(table, sql.SQL(", ").join(definitions)))

    # HEADER MATCH makes PostgreSQL check the CSV header against the column list.
    copy = sql.SQL(
        "copy {} ({}) from stdin with (format csv, header match, encoding 'UTF8')"
    ).format(table, sql.SQL(", ").join(sql.Identifier(c.name) for c in columns))
    with conn.cursor() as cur, cur.copy(copy) as pipe, open(csv_path, "rb") as f:
        while chunk := f.read(1 << 20):
            pipe.write(chunk)

    for column in spec.unique:
        conn.execute(sql.SQL("create unique index on {} ({})").format(
            table, sql.Identifier(column)))
    for column in spec.indexed:
        conn.execute(sql.SQL("create index on {} ({})").format(table, sql.Identifier(column)))
    conn.execute(sql.SQL("analyze {}").format(table))

    (count,) = conn.execute(sql.SQL("select count(*) from {}").format(table)).fetchone()
    return count


def _validate(conn: psycopg.Connection, physical: dict[str, str], counts: dict[str, int],
              upstream_counts: dict[str, int], previous_counts: dict[str, int],
              allow_shrink: bool) -> list[str]:
    problems = []
    for table, count in counts.items():
        if count == 0:
            problems.append(f"{table} is empty")
        if count != upstream_counts[table]:
            problems.append(
                f"{table} loaded {count:,} rows but the archive reported {upstream_counts[table]:,}"
            )
        previous = previous_counts.get(table)
        if previous and count < previous * (1 - MAX_SHRINK) and not allow_shrink:
            problems.append(
                f"{table} shrank from {previous:,} to {count:,} rows "
                "(pass --allow-shrink if that is expected)"
            )

    # Every planet must have exactly one default solution, and every default
    # solution must belong to a planet in the composite table.
    ps = sql.Identifier(PG_SCHEMA, physical["ps"])
    comp = sql.Identifier(PG_SCHEMA, physical["pscomppars"])
    (mismatched,) = conn.execute(sql.SQL(
        """
        select count(*) from (
            select pl_name, count(*) as n from {ps} where default_flag = 1 group by pl_name
        ) d
        full join {comp} c using (pl_name)
        where d.n is distinct from 1 or c.pl_name is null
        """
    ).format(ps=ps, comp=comp)).fetchone()
    if mismatched:
        problems.append(
            f"{mismatched} planets lack exactly one default solution in ps matching pscomppars"
        )
    return problems


def _publish(conn: psycopg.Connection, release_id: int, physical: dict[str, str]) -> None:
    """Point the public views at the new tables and flip release status in one transaction."""
    with conn.transaction():
        conn.execute(
            "update catalog_releases set status = 'superseded'"
            " where catalog_id = %s and status = 'active'",
            (CATALOG.id,),
        )
        for spec in TABLES:
            view = sql.Identifier(PG_SCHEMA, spec.name)
            conn.execute(sql.SQL("drop view if exists {}").format(view))
            conn.execute(sql.SQL(
                "create view {} as select {}::bigint as catalog_release_id, t.* from {} t"
            ).format(view, sql.Literal(release_id),
                     sql.Identifier(PG_SCHEMA, physical[spec.name])))
        conn.execute(
            "update catalog_releases set status = 'active', activated_at = now() where id = %s",
            (release_id,),
        )
