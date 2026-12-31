"""Whether a restored copy is judged rightly (arcosmos_ingest.restore_check).

`compare` is given made-up inventories. `read` runs against the real tables, and is skipped when
TEST_DATABASE_URL isn't set, as test_normalize_identifier.py says.
"""
from __future__ import annotations

import os
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

import psycopg
import pytest

from arcosmos_ingest.config import Config, ConfigError
from arcosmos_ingest.restore_check import (CATALOG_TABLES, DELETABLE, Inventory, check, compare,
                                           snapshot, text)

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
MIGRATIONS = Path(__file__).resolve().parents[2] / "db" / "migrations"

LIVE = Inventory(
    objects=frozenset({"table public.accounts", "index public.accounts_pkey"}),
    broken_indexes=frozenset(), extensions=frozenset({"plpgsql", "pg_trgm"}),
    migrations={"0001_a": "x", "0002_b": "y"}, releases=frozenset({"simbad 2026-10-14"}),
    grants=frozenset({"arcosmos_api_writer: INSERT on public.accounts"}),
    members=frozenset({"api in arcosmos_api_writer", "api in pg_read_all_data"}),
    rows={"accounts": 3, "lab_answers": 0}, estimates={"simbad.basic": 1000, "nea.ps": None},
    ids={t: frozenset({"1", "2"}) for t in DELETABLE}, revoked_keys=frozenset({"k1"}),
    named_students=frozenset({"1"}), last_request=datetime(2026, 12, 31, tzinfo=UTC),
    finds_sample=True)


def problems(live=LIVE, **changes) -> tuple[str, ...]:
    return compare(replace(LIVE, **changes), live, LIVE.migrations).problems


def test_a_copy_like_production_is_whole():
    result = compare(LIVE, LIVE, LIVE.migrations)
    assert result.problems == () and result.undone == ()
    assert text(LIVE, LIVE, result).endswith("The restored copy is whole.")


@pytest.mark.parametrize("changes, said", [
    ({"objects": frozenset({"table public.accounts"})}, "index public.accounts_pkey"),
    ({"broken_indexes": frozenset({"accounts_pkey"})}, "broken: accounts_pkey"),
    ({"extensions": frozenset({"plpgsql"})}, "pg_trgm"),
    ({"migrations": {"0001_a": "x"}}, "0002_b"),
    ({"releases": frozenset({"simbad 2026-09-01"})}, "simbad 2026-10-14"),
    ({"grants": frozenset()}, "INSERT on public.accounts"),
    ({"members": frozenset({"api in pg_read_all_data"})}, "arcosmos_api_writer"),
    ({"rows": {"accounts": 0, "lab_answers": 0}}, "accounts"),
    ({"estimates": {"simbad.basic": 900, "nea.ps": None}}, "simbad.basic"),
    ({"finds_sample": False}, "Sirius"),
])
def test_what_is_wrong_with_a_copy_is_said(changes, said):
    assert any(said in p for p in problems(**changes))


def test_fewer_rows_than_production_is_not_a_problem():
    assert problems(rows={"accounts": 2, "lab_answers": 0}) == ()


def test_alone_it_is_held_to_this_checkouts_migrations():
    assert problems(live=None) == ()
    assert any("0002_b" in p for p in problems(live=None, migrations={"0001_a": "x"}))
    assert any("pg_trgm" in p for p in problems(live=None, extensions=frozenset({"plpgsql"})))


def test_what_going_live_would_undo():
    copy = replace(LIVE, ids={**LIVE.ids, "auth_user": frozenset({"1", "2", "3"})},
                   revoked_keys=frozenset(), named_students=frozenset({"1", "2"}))
    assert compare(copy, LIVE, LIVE.migrations).undone == (
        "1 deleted from auth_user since the backup",
        "1 API keys or connected apps revoked since the backup",
        "1 students' names removed since the backup")


def config(restored: str | None) -> Config:
    return Config(database_url="postgresql://a:one@h/db", data_dir=Path(),
                  migrations_dir=MIGRATIONS, r2=None, production=True,
                  restored_database_url=restored)


def test_it_wants_another_database():
    with pytest.raises(ConfigError, match="not set in ingest/.env.production"):
        check(config(None))
    with pytest.raises(ConfigError, match="same database"):
        check(config("postgresql://a:two@h:5432/db?sslmode=require"))


@pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")
def test_reads_a_real_database():
    with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
        found = snapshot(conn)
    tables = {o.removeprefix("table public.") for o in found.objects
              if o.startswith("table public.")}
    assert CATALOG_TABLES <= tables
    assert tables - CATALOG_TABLES == set(found.rows)
    assert {"accounts", "api_keys", "lab_answers", "auth_user"} <= set(found.rows)
    assert found.finds_sample and found.releases and not found.broken_indexes
    assert set(found.migrations) == {p.stem for p in MIGRATIONS.glob("*.sql")}
    # The real copy of a database is itself. Only a local one may have no role for the API.
    assert all("No role belongs to" in p for p in compare(found, found, found.migrations).problems)
