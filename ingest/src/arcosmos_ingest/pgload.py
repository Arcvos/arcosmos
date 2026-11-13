"""Creating and filling one release table from a CSV file."""

from __future__ import annotations

import logging
import re
from pathlib import Path

import psycopg
from psycopg import sql

from .releases import Column, IngestError

log = logging.getLogger(__name__)

# Columns the pipeline adds to every loaded table and view.
RESERVED_COLUMNS = {"source_row", "catalog_release_id"}


def table_suffix(release_identifier: str) -> str:
    """Suffix naming a release's tables, e.g. '2026-11-11' -> 'r20261111'."""
    cleaned = re.sub(r"[^a-z0-9]", "", release_identifier.lower())
    if not cleaned or len(cleaned) > 40:
        raise IngestError(f"Release identifier {release_identifier!r} can't name a table.")
    return f"r{cleaned}"


def load_csv(conn: psycopg.Connection, schema: str, physical: str, columns: list[Column],
             csv_path: Path, *, unique: tuple[str, ...] = (),
             indexed: tuple[str, ...] = ()) -> int:
    """Create schema.physical and COPY a CSV into it. Returns the row count.

    The CSV must have a header row naming exactly `columns`, in order; PostgreSQL
    checks that (HEADER MATCH). Empty unquoted fields load as NULL.
    """
    if clash := RESERVED_COLUMNS & {c.name for c in columns}:
        raise IngestError(f"{physical} has columns the loader reserves: {sorted(clash)}")

    table = sql.Identifier(schema, physical)
    log.info("loading %s.%s", schema, physical)
    conn.execute(sql.SQL("drop table if exists {}").format(table))
    # source_row is the row's 1-based position in the source file, so every value
    # traces back to one line of the retained raw file.
    definitions = [sql.SQL("source_row integer generated always as identity primary key")]
    definitions += [
        sql.SQL("{} {}").format(sql.Identifier(c.name), sql.SQL(c.pg_type)) for c in columns
    ]
    conn.execute(sql.SQL("create table {} ({})").format(table, sql.SQL(", ").join(definitions)))

    copy = sql.SQL(
        "copy {} ({}) from stdin with (format csv, header match, encoding 'UTF8')"
    ).format(table, sql.SQL(", ").join(sql.Identifier(c.name) for c in columns))
    with conn.cursor() as cur, cur.copy(copy) as pipe, open(csv_path, "rb") as f:
        while chunk := f.read(1 << 20):
            pipe.write(chunk)

    for column in unique:
        conn.execute(sql.SQL("create unique index on {} ({})").format(
            table, sql.Identifier(column)))
    for column in indexed:
        conn.execute(sql.SQL("create index on {} ({})").format(table, sql.Identifier(column)))
    conn.execute(sql.SQL("analyze {}").format(table))

    (count,) = conn.execute(sql.SQL("select count(*) from {}").format(table)).fetchone()
    return count
