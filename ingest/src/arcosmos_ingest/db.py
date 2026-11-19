from __future__ import annotations

import hashlib
import logging
from pathlib import Path

import psycopg

log = logging.getLogger(__name__)


class MigrationError(RuntimeError):
    pass


# While a statement runs, the server checks this often that the ingest is still connected,
# and cancels the statement if it isn't. Without it, an ingest killed mid-statement (Ctrl+C
# through pnpm on Windows ends Python before it can cancel) keeps running on the server
# until the statement ends, holding its locks: an hour, for one identity sync.
CLIENT_CHECK_INTERVAL = "5s"


def connect(database_url: str) -> psycopg.Connection:
    # Autocommit, with explicit `conn.transaction()` blocks wherever atomicity matters.
    conn = psycopg.connect(database_url, autocommit=True, application_name="arcosmos-ingest")
    try:
        conn.execute("select set_config('client_connection_check_interval', %s, false)",
                     (CLIENT_CHECK_INTERVAL,))
    except psycopg.Error:
        # Only some platforms support it (Linux and macOS do; Windows doesn't).
        log.debug("client_connection_check_interval isn't available on this server")
    return conn


def _migration_files(migrations_dir: Path) -> list[tuple[str, str, str]]:
    files = []
    for path in sorted(migrations_dir.glob("*.sql")):
        body = path.read_text(encoding="utf-8")
        files.append((path.stem, hashlib.sha256(body.encode("utf-8")).hexdigest(), body))
    if not files:
        raise MigrationError(f"No migrations found in {migrations_dir}")
    return files


def _applied(conn: psycopg.Connection) -> dict[str, str]:
    conn.execute(
        """
        create table if not exists schema_migrations (
            version     text primary key,
            sha256      text not null,
            applied_at  timestamptz not null default now()
        )
        """
    )
    return dict(conn.execute("select version, sha256 from schema_migrations").fetchall())


def migrate(conn: psycopg.Connection, migrations_dir: Path) -> list[str]:
    """Apply pending migrations in order, each in its own transaction."""
    applied = _applied(conn)
    newly_applied = []
    for name, digest, body in _migration_files(migrations_dir):
        if name in applied:
            if applied[name] != digest:
                raise MigrationError(
                    f"{name}.sql changed after it was applied. Add a new migration instead."
                )
            continue
        log.info("applying migration %s", name)
        with conn.transaction():
            conn.execute(body)
            conn.execute(
                "insert into schema_migrations (version, sha256) values (%s, %s)", (name, digest)
            )
        newly_applied.append(name)
    return newly_applied


def require_migrated(conn: psycopg.Connection, migrations_dir: Path) -> None:
    applied = _applied(conn)
    pending = [name for name, _, _ in _migration_files(migrations_dir) if name not in applied]
    if pending:
        raise MigrationError(
            f"Pending migrations: {', '.join(pending)}. Run `arcosmos-ingest migrate` first."
        )
