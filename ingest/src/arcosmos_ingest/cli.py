from __future__ import annotations

import argparse
import logging
import sys
from datetime import UTC, datetime

from psycopg.rows import dict_row

from .config import ConfigError, load_config
from .db import MigrationError, connect, migrate
from .rawstore import RawStoreError
from .releases import IngestError
from .sources import nasa_exoplanet_archive


def _utc(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%d %H:%M UTC")


def _status(database_url: str) -> None:
    with connect(database_url) as conn, conn.cursor(row_factory=dict_row) as cur:
        releases = cur.execute(
            """
            select r.catalog_id, r.release_identifier, r.status, r.row_counts, r.activated_at
            from catalog_releases r
            order by r.catalog_id, r.id desc
            """
        ).fetchall()
        runs = cur.execute(
            """
            select id, catalog_id, status, started_at, finished_at, error
            from ingestion_runs order by id desc limit 5
            """
        ).fetchall()

    print("Releases")
    if not releases:
        print("  (none)")
    for r in releases:
        counts = ", ".join(f"{k}={v:,}" for k, v in (r["row_counts"] or {}).items())
        activated = _utc(r["activated_at"]) if r["activated_at"] else ""
        print(f"  {r['catalog_id']:<26} {r['release_identifier']:<12} {r['status']:<11} "
              f"{activated:<21} {counts}")
    print("Recent runs")
    for r in runs:
        line = f"  #{r['id']:<4} {r['catalog_id']:<26} {r['status']:<10} {_utc(r['started_at'])}"
        if r["error"]:
            line += f"  {r['error'][:120]}"
        print(line)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="arcosmos-ingest", description="Load astronomical catalogs into Arcosmos storage."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("migrate", help="apply pending database migrations from db/migrations")
    commands.add_parser("status", help="list catalog releases and recent ingestion runs")
    nea = commands.add_parser("nea", help="snapshot the NASA Exoplanet Archive into PostgreSQL")
    nea.add_argument("--release", help="release identifier (default: today's UTC date)")
    nea.add_argument("--refresh", action="store_true",
                     help="download again even if this release's files are already cached")
    nea.add_argument("--allow-shrink", action="store_true",
                     help="publish even if a table lost more than 5%% of its rows")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(message)s",
                        datefmt="%H:%M:%S")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("botocore").setLevel(logging.WARNING)

    try:
        cfg = load_config()
        if args.command == "migrate":
            with connect(cfg.database_url) as conn:
                applied = migrate(conn, cfg.migrations_dir)
            print(f"Applied {', '.join(applied)}" if applied else "Database is up to date.")
        elif args.command == "status":
            _status(cfg.database_url)
        elif args.command == "nea":
            nasa_exoplanet_archive.run(cfg, release=args.release, refresh=args.refresh,
                                       allow_shrink=args.allow_shrink)
    except (ConfigError, MigrationError, IngestError, RawStoreError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
