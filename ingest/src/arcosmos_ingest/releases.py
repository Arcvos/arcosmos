"""Bookkeeping for catalogs, releases, their raw files and columns, and ingestion runs."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb


class IngestError(RuntimeError):
    pass


@dataclass(frozen=True)
class CatalogInfo:
    id: str
    name: str
    provider: str
    hosting_tier: str
    description: str | None = None
    homepage_url: str | None = None
    license: str | None = None
    citation: str | None = None


@dataclass(frozen=True)
class Column:
    name: str
    ordinal: int
    upstream_datatype: str | None
    pg_type: str
    unit: str | None
    ucd: str | None
    description: str | None
    documented: bool
    details: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ReleaseFile:
    name: str
    storage_uri: str | None
    source_url: str
    sha256: str
    bytes: int
    stored_bytes: int | None
    row_count: int | None
    retrieved_at: datetime


def upsert_catalog(conn: psycopg.Connection, c: CatalogInfo) -> None:
    conn.execute(
        """
        insert into catalogs
            (id, name, provider, description, homepage_url, hosting_tier, license, citation)
        values (%s, %s, %s, %s, %s, %s, %s, %s)
        on conflict (id) do update set
            name = excluded.name,
            provider = excluded.provider,
            description = excluded.description,
            homepage_url = excluded.homepage_url,
            hosting_tier = excluded.hosting_tier,
            license = excluded.license,
            citation = excluded.citation,
            updated_at = now()
        """,
        (c.id, c.name, c.provider, c.description, c.homepage_url, c.hosting_tier, c.license,
         c.citation),
    )


def lock_catalog(conn: psycopg.Connection, catalog_id: str) -> None:
    """Session-level lock so two ingests of the same catalog never overlap."""
    (locked,) = conn.execute(
        "select pg_try_advisory_lock(hashtextextended(%s, 0))", (f"ingest:{catalog_id}",)
    ).fetchone()
    if not locked:
        raise IngestError(f"Another ingest of {catalog_id} is already running.")


def start_run(conn: psycopg.Connection, catalog_id: str, ingest_version: str,
              details: dict[str, Any]) -> int:
    (run_id,) = conn.execute(
        "insert into ingestion_runs (catalog_id, ingest_version, details)"
        " values (%s, %s, %s) returning id",
        (catalog_id, ingest_version, Jsonb(details)),
    ).fetchone()
    return run_id


def start_job_run(conn: psycopg.Connection, job: str, ingest_version: str,
                  details: dict[str, Any]) -> int:
    """A run that isn't one catalog's release, such as identity sync."""
    (run_id,) = conn.execute(
        "insert into ingestion_runs (job, ingest_version, details)"
        " values (%s, %s, %s) returning id",
        (job, ingest_version, Jsonb(details)),
    ).fetchone()
    return run_id


@contextmanager
def publishing(conn: psycopg.Connection, run_id: int) -> Iterator[None]:
    """A transaction that changes what the API serves, noted on its run as it commits.

    The API's response cache keeps answers until the newest run's finished_at moves
    (api/src/v1/cache.ts). Were that set only by finish_run, a process killed between
    publishing and finishing would leave the API serving its old answers for days. So a
    run still 'running' has finished_at too, once it has published something: when it last
    did.
    """
    with conn.transaction():
        yield
        # Not now(), which is when the transaction began.
        conn.execute("update ingestion_runs set finished_at = clock_timestamp() where id = %s",
                     (run_id,))


def finish_run(conn: psycopg.Connection, run_id: int, status: str, *,
               release_id: int | None = None, error: str | None = None,
               details: dict[str, Any] | None = None) -> None:
    conn.execute(
        """
        update ingestion_runs set
            status = %s,
            finished_at = now(),
            error = %s,
            catalog_release_id = coalesce(%s::bigint, catalog_release_id),
            details = details || %s
        where id = %s
        """,
        (status, error, release_id, Jsonb(details or {}), run_id),
    )


def active_release(conn: psycopg.Connection, catalog_id: str) -> dict[str, Any] | None:
    with conn.cursor(row_factory=dict_row) as cur:
        return cur.execute(
            "select * from catalog_releases where catalog_id = %s and status = 'active'",
            (catalog_id,),
        ).fetchone()


def release_by_identifier(conn: psycopg.Connection, catalog_id: str,
                          release_identifier: str) -> dict[str, Any] | None:
    with conn.cursor(row_factory=dict_row) as cur:
        return cur.execute(
            "select * from catalog_releases where catalog_id = %s and release_identifier = %s",
            (catalog_id, release_identifier),
        ).fetchone()


def delete_release(conn: psycopg.Connection, release_id: int) -> None:
    conn.execute("delete from catalog_releases where id = %s", (release_id,))


def create_release(conn: psycopg.Connection, *, catalog_id: str, release_identifier: str,
                   source_url: str | None, retrieved_at: datetime | None, content_sha256: str,
                   schema_version: int, ingest_version: str,
                   metadata: dict[str, Any]) -> int:
    (release_id,) = conn.execute(
        """
        insert into catalog_releases
            (catalog_id, release_identifier, source_url, retrieved_at, content_sha256,
             schema_version, ingest_version, metadata)
        values (%s, %s, %s, %s, %s, %s, %s, %s)
        returning id
        """,
        (catalog_id, release_identifier, source_url, retrieved_at, content_sha256,
         schema_version, ingest_version, Jsonb(metadata)),
    ).fetchone()
    return release_id


def set_release_status(conn: psycopg.Connection, release_id: int, status: str) -> None:
    conn.execute("update catalog_releases set status = %s where id = %s", (status, release_id))


def set_row_counts(conn: psycopg.Connection, release_id: int, counts: dict[str, int]) -> None:
    conn.execute(
        "update catalog_releases set row_counts = %s where id = %s", (Jsonb(counts), release_id)
    )


def add_release_metadata(conn: psycopg.Connection, release_id: int,
                         metadata: dict[str, Any]) -> None:
    conn.execute(
        "update catalog_releases set metadata = metadata || %s where id = %s",
        (Jsonb(metadata), release_id),
    )


def record_files(conn: psycopg.Connection, release_id: int, files: list[ReleaseFile]) -> None:
    with conn.cursor() as cur:
        cur.executemany(
            """
            insert into catalog_release_files
                (catalog_release_id, name, storage_uri, source_url, sha256, bytes,
                 stored_bytes, row_count, retrieved_at)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            [(release_id, f.name, f.storage_uri, f.source_url, f.sha256, f.bytes,
              f.stored_bytes, f.row_count, f.retrieved_at) for f in files],
        )


def record_columns(conn: psycopg.Connection, release_id: int, table_name: str,
                   columns: list[Column]) -> None:
    with conn.cursor() as cur:
        cur.executemany(
            """
            insert into catalog_columns
                (catalog_release_id, table_name, column_name, ordinal, upstream_datatype,
                 pg_type, unit, ucd, description, documented, details)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            [(release_id, table_name, c.name, c.ordinal, c.upstream_datatype, c.pg_type,
              c.unit, c.ucd, c.description, c.documented, Jsonb(c.details)) for c in columns],
        )
