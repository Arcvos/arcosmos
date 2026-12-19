"""The release lifecycle every catalog load shares.

1. The job takes a snapshot: downloads files, or gathers the input releases of a
   derived table, and fingerprints them.
2. A snapshot identical to the active release is skipped.
3. Raw files are retained, the job loads new release tables, and both the job's
   checks and the generic ones run.
4. Publishing points the public views at the new tables and flips release status
   in one transaction.

A failure at any step marks the release failed and leaves the active one untouched.
"""

from __future__ import annotations

import hashlib
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Protocol

import psycopg
from psycopg import sql

from . import releases
from .config import Config, ingest_version
from .db import connect, require_migrated
from .downloads import DownloadedFile, sha256_file
from .pgload import table_suffix
from .rawstore import open_raw_store
from .releases import CatalogInfo, Column, IngestError, ReleaseFile

log = logging.getLogger(__name__)

MANIFEST_FILE = "manifest.json"
# Refuse to publish a release that lost more than this share of any table's rows.
MAX_SHRINK = 0.05


@dataclass(frozen=True)
class SnapshotFile:
    name: str
    path: Path
    source_url: str
    sha256: str
    bytes: int
    retrieved_at: datetime

    @property
    def gzipped(self) -> bool:
        return self.name.endswith(".gz")


@dataclass
class Snapshot:
    release_identifier: str
    content_sha256: str
    source_url: str | None = None
    retrieved_at: datetime | None = None
    files: list[SnapshotFile] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class LoadedTable:
    name: str                       # view name inside the job's schema
    physical: str                   # the release table behind the view
    columns: list[Column]
    row_count: int
    source_file: str | None = None  # snapshot file the rows came from
    details: dict[str, Any] = field(default_factory=dict)  # recorded on the release
    allow_empty: bool = False       # e.g. a list of changes, which can have none


class Job(Protocol):
    catalog: CatalogInfo
    pg_schema: str
    schema_version: int

    def snapshot(self, cfg: Config, conn: psycopg.Connection, *, release: str | None,
                 refresh: bool) -> Snapshot: ...

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]: ...

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]: ...

    # Optional: `after_publish(cfg, conn, release_id, snapshot)` runs once the release is
    # active, for housekeeping such as dropping old tables. Its failure is only logged.


def content_sha256(files: list[SnapshotFile]) -> str:
    lines = sorted(f"{f.name} {f.sha256}" for f in files)
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def downloaded_snapshot(
    workdir: Path, refresh: bool,
    download: Callable[[Path], tuple[list[DownloadedFile], dict[str, Any]]],
) -> tuple[list[SnapshotFile], dict[str, Any]]:
    """Download once per release directory. Reruns reuse the files after re-checking hashes.

    `download` returns the files plus any extra facts to keep with them (such as
    upstream row counts), which are stored in the manifest and returned again on reuse.
    """
    manifest_path = workdir / MANIFEST_FILE
    if manifest_path.exists() and not refresh:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for f in manifest["files"]:
            if sha256_file(workdir / f["name"]) != f["sha256"]:
                raise IngestError(
                    f"Cached {f['name']} no longer matches its checksum. Rerun with --refresh."
                )
        log.info("reusing files downloaded to %s", workdir)
    else:
        workdir.mkdir(parents=True, exist_ok=True)
        manifest_path.unlink(missing_ok=True)
        downloaded, extra = download(workdir)
        manifest = {**extra, "files": [f.to_json() for f in downloaded]}
        part = manifest_path.with_name(MANIFEST_FILE + ".part")
        part.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        part.replace(manifest_path)

    files = [
        SnapshotFile(
            name=f["name"],
            path=workdir / f["name"],
            source_url=f["source_url"],
            sha256=f["sha256"],
            bytes=f["bytes"],
            retrieved_at=datetime.fromisoformat(f["retrieved_at"]),
        )
        for f in manifest["files"]
    ]
    extra = {k: v for k, v in manifest.items() if k != "files"}
    return files, extra


def run(cfg: Config, job: Job, *, release: str | None = None, refresh: bool = False,
        allow_shrink: bool = False) -> None:
    catalog = job.catalog
    version = ingest_version()

    with connect(cfg.database_url, work_mem=cfg.work_mem) as conn:
        require_migrated(conn, cfg.migrations_dir)
        releases.lock_catalog(conn, catalog.id)
        releases.upsert_catalog(conn, catalog)
        run_id = releases.start_run(conn, catalog.id, version, {})
        release_id: int | None = None
        try:
            store = open_raw_store(cfg)
            snap = job.snapshot(cfg, conn, release=release, refresh=refresh)

            active = releases.active_release(conn, catalog.id)
            if active and active["content_sha256"] == snap.content_sha256:
                log.info("%s unchanged since release %s; nothing to load",
                         catalog.id, active["release_identifier"])
                releases.finish_run(conn, run_id, "skipped", release_id=active["id"],
                                    details={"reason": "unchanged",
                                             "release": snap.release_identifier})
                return

            existing = releases.release_by_identifier(conn, catalog.id, snap.release_identifier)
            if existing:
                if existing["status"] in ("active", "superseded"):
                    raise IngestError(
                        f"Release {snap.release_identifier} of {catalog.id} was already "
                        "published with different content. Pass --release with a new identifier."
                    )
                log.info("discarding unfinished attempt at release %s", snap.release_identifier)
                releases.delete_release(conn, existing["id"])

            release_id = releases.create_release(
                conn,
                catalog_id=catalog.id,
                release_identifier=snap.release_identifier,
                source_url=snap.source_url,
                retrieved_at=snap.retrieved_at,
                content_sha256=snap.content_sha256,
                schema_version=job.schema_version,
                ingest_version=version,
                metadata=snap.metadata,
            )

            # Retain the raw files before loading anything, so every release can be rebuilt.
            stored = {}
            for f in snap.files:
                key = f"raw/{catalog.id}/{snap.release_identifier}/{f.name}"
                if not f.gzipped:
                    key += ".gz"
                stored[f.name] = store.put(key, f.path, f.sha256, compress=not f.gzipped)

            conn.execute(sql.SQL("create schema if not exists {}").format(
                sql.Identifier(job.pg_schema)))
            tables = job.load(conn, snap, table_suffix(snap.release_identifier))

            previous_counts = active["row_counts"] if active else {}
            problems = _check_shrinkage(tables, previous_counts, allow_shrink)
            problems += job.validate(conn, snap, tables)
            if problems:
                raise IngestError("Validation failed: " + "; ".join(problems))

            counts = {t.name: t.row_count for t in tables}
            rows_by_file = {t.source_file: t.row_count for t in tables if t.source_file}
            table_details = {t.name: t.details for t in tables if t.details}
            with conn.transaction():
                for t in tables:
                    releases.record_columns(conn, release_id, t.name, t.columns)
                releases.record_files(conn, release_id, [
                    ReleaseFile(
                        name=f.name,
                        storage_uri=stored[f.name].uri,
                        source_url=f.source_url,
                        sha256=f.sha256,
                        bytes=f.bytes,
                        stored_bytes=stored[f.name].stored_bytes,
                        row_count=rows_by_file.get(f.name),
                        retrieved_at=f.retrieved_at,
                    )
                    for f in snap.files
                ])
                releases.set_row_counts(conn, release_id, counts)
                if table_details:
                    releases.add_release_metadata(conn, release_id, {"tables": table_details})

            _publish(conn, job, run_id, release_id, tables)
            if after_publish := getattr(job, "after_publish", None):
                try:
                    after_publish(cfg, conn, release_id, snap)
                except Exception:
                    log.exception("housekeeping after publishing %s failed; the release is "
                                  "active", snap.release_identifier)

            undocumented = {
                t.name: n for t in tables if (n := sum(not c.documented for c in t.columns))
            }
            details: dict[str, Any] = {"release": snap.release_identifier, "row_counts": counts}
            if undocumented:
                details["undocumented_columns"] = undocumented
            if table_details:
                details["tables"] = table_details
            releases.finish_run(conn, run_id, "succeeded", release_id=release_id,
                                details=details)
            log.info("release %s of %s is active: %s", snap.release_identifier, catalog.id,
                     ", ".join(f"{k}={v:,}" for k, v in counts.items()))
        except BaseException as exc:
            _record_failure(conn, run_id, release_id, exc)
            raise


def _check_shrinkage(tables: list[LoadedTable], previous_counts: dict[str, int],
                     allow_shrink: bool) -> list[str]:
    problems = []
    for t in tables:
        if t.row_count == 0 and not t.allow_empty:
            problems.append(f"{t.name} is empty")
        previous = previous_counts.get(t.name)
        if previous and t.row_count < previous * (1 - MAX_SHRINK) and not allow_shrink:
            problems.append(
                f"{t.name} shrank from {previous:,} to {t.row_count:,} rows "
                "(pass --allow-shrink if that is expected)"
            )
    return problems


def _publish(conn: psycopg.Connection, job: Job, run_id: int, release_id: int,
             tables: list[LoadedTable]) -> None:
    """Point the public views at the new tables and flip release status in one transaction."""
    with releases.publishing(conn, run_id):
        conn.execute(
            "update catalog_releases set status = 'superseded'"
            " where catalog_id = %s and status = 'active'",
            (job.catalog.id,),
        )
        for t in tables:
            view = sql.Identifier(job.pg_schema, t.name)
            conn.execute(sql.SQL("drop view if exists {}").format(view))
            conn.execute(sql.SQL(
                "create view {} as select {}::bigint as catalog_release_id, t.* from {} t"
            ).format(view, sql.Literal(release_id), sql.Identifier(job.pg_schema, t.physical)))
        conn.execute(
            "update catalog_releases set status = 'active', activated_at = now() where id = %s",
            (release_id,),
        )


def _record_failure(conn: psycopg.Connection, run_id: int, release_id: int | None,
                    exc: BaseException) -> None:
    # Best effort: if the connection itself is gone, keep the original error visible.
    try:
        if release_id is not None:
            releases.set_release_status(conn, release_id, "failed")
        releases.finish_run(conn, run_id, "failed", error=f"{type(exc).__name__}: {exc}")
    except Exception:
        log.exception("could not record the failed run")
