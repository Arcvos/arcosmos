"""The growth report (arcosmos_ingest.growth), against the real tables.

Each test's rows are rolled back, and the accounts already there are left out as our own, so
only the test's own are counted. Skipped when TEST_DATABASE_URL isn't set, as
test_normalize_identifier.py says.
"""
from __future__ import annotations

import os
from datetime import timedelta
from uuid import uuid4

import psycopg
import pytest

from arcosmos_ingest import growth
from arcosmos_ingest.growth import read, report, text

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")


@pytest.fixture
def conn():
    with psycopg.connect(DATABASE_URL) as connection:
        # One snapshot, so accounts other work makes meanwhile aren't seen.
        connection.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ
        yield connection
        connection.rollback()


@pytest.fixture
def others(conn) -> list[str]:
    return [i for (i,) in conn.execute("select id::text from accounts")]


def account(conn, *, days_ago: int = 0, email: str | None = None) -> str:
    user = None
    if email:
        user = f"test-{uuid4()}"
        conn.execute("insert into auth_user (id, name, email) values (%s, 'Test', %s)", (user, email))
    return conn.execute(
        "insert into accounts (name, personal_user_id, created_at)"
        " values ('Test', %s, now() - make_interval(days => %s)) returning id::text",
        (user, days_ago)).fetchone()[0]


def key(conn, owner: str, *, days_ago: int = 0, app: bool = False, revoked: bool = False) -> str:
    return conn.execute(
        "insert into api_keys (account_id, prefix, secret_sha256, created_at, oauth_client_id, revoked_at)"
        " values (%s, 'arc_test00', %s, now() - make_interval(days => %s), %s,"
        "         case when %s then now() end) returning id::text",
        (owner, uuid4().hex * 2, days_ago, "test-app" if app else None, revoked)).fetchone()[0]


def called(conn, key_id: str, *, days_ago: int, status: int = 200) -> None:
    conn.execute(
        "insert into api_usage_daily (api_key_id, day, method, route, status, requests, first_at, last_at)"
        " select %s, (t at time zone 'UTC')::date, 'GET', '/objects/{identifier}', %s, 3, t, t"
        " from (select now() - make_interval(days => %s) as t) s", (key_id, status, days_ago))


def found(conn, owner: str, source: str | None, detail: str | None = None, *, days_ago: int = 0):
    conn.execute(
        "insert into account_found_arcosmos (account_id, source, detail, answered_at)"
        " values (%s, %s, %s, now() - make_interval(days => %s))", (owner, source, detail, days_ago))


def test_counts_each_step_once_per_account(conn, others):
    account(conn)                                   # signed up only
    key(conn, account(conn))                        # made a key, never called
    back = account(conn, days_ago=30)               # called weeks ago, and this week again
    old = key(conn, back, days_ago=30, revoked=True)
    called(conn, old, days_ago=29)
    called(conn, key(conn, back), days_ago=0, status=404)
    gone = account(conn, days_ago=30)               # called once, with a key since revoked
    called(conn, key(conn, gone, days_ago=20, revoked=True), days_ago=20)
    app = account(conn)                             # only through a connected app
    called(conn, key(conn, app, app=True), days_ago=1)

    r = read(conn, own=others, weeks=8)
    assert (r.signed_up, r.made_key, r.called, r.called_by_app_only) == (5, 3, 3, 1)
    assert r.called_last_7_days == 2
    assert r.paid == 0


def test_weeks_run_from_monday_and_add_up(conn, others):
    a = account(conn, days_ago=14)
    k = key(conn, a, days_ago=14)
    called(conn, k, days_ago=14)
    called(conn, k, days_ago=0)
    r = read(conn, own=others, weeks=3)
    assert [w.start.weekday() for w in r.weeks] == [0, 0, 0]
    assert [r.weeks[0].start - w.start for w in r.weeks] == [timedelta(weeks=n) for n in range(3)]
    this, last, before = r.weeks
    assert (before.signed_up, before.first_key, before.first_call, before.called) == (1, 1, 1, 1)
    assert (last.signed_up, last.called) == (0, 0)
    assert (this.signed_up, this.first_key, this.first_call, this.called) == (0, 0, 0, 1)


def test_the_last_seven_days_end_now(conn, others):
    called(conn, key(conn, account(conn)), days_ago=6)
    called(conn, key(conn, account(conn)), days_ago=7)
    assert read(conn, own=others).called_last_7_days == 1


def test_leaves_out_our_own_accounts(conn, others):
    by_email = account(conn, email="Ours@arcosmos.test")
    by_id = account(conn)
    called(conn, key(conn, by_email), days_ago=0)
    found(conn, by_id, "reddit")
    r = read(conn, own=[*others, "ours@ARCOSMOS.test", by_id, "nobody@arcosmos.test"])
    assert (r.signed_up, r.called, r.answers) == (0, 0, ())
    assert r.left_out == len(others) + 2
    # Told by its place, never by the address itself.
    assert r.own_unknown == (len(others) + 3,)
    assert "@" not in text(r)


def test_counts_only_live_subscriptions_that_are_paid(conn, others):
    def subscribed(status: str, *, live: bool = True, plan: str | None = "starter"):
        conn.execute(
            "insert into billing_subscriptions (id, account_id, status, plan_id, livemode)"
            " values (%s, %s, %s, %s, %s)", (f"sub_{uuid4().hex}", account(conn), status, plan, live))
    subscribed("active")
    subscribed("past_due")
    subscribed("trialing")
    subscribed("canceled")
    subscribed("active", live=False)
    subscribed("active", plan=None)
    assert read(conn, own=others).paid == 2


def test_counts_answers_and_skips(conn, others):
    found(conn, account(conn), "youtube")
    found(conn, account(conn), "youtube", days_ago=8)
    found(conn, account(conn), None)
    found(conn, account(conn), "other", "A talk\x1b[2J at ESO")
    r = read(conn, own=others)
    assert [(a.source, a.total, a.last_7_days) for a in r.answers] == [
        ("youtube", 2, 1), ("other", 1, 1), (None, 1, 1)]
    printed = text(r)
    assert "A talk?[2J at ESO" in printed and "\x1b" not in printed


def test_an_answer_goes_with_its_account(conn, others):
    a = account(conn)
    found(conn, a, "reddit")
    conn.execute("delete from accounts where id = %s", (a,))
    assert read(conn, own=others).answers == ()


def test_prints_the_rest_before_the_newer_tables_exist(conn, others, monkeypatch):
    account(conn)
    monkeypatch.setattr(growth, "_exists", lambda *_: False)
    r = read(conn, own=others)
    assert (r.signed_up, r.paid, r.answers) == (1, None, None)
    assert "no billing tables here yet" in text(r) and "migration 0030" in text(r)


def test_the_report_cannot_write(monkeypatch):
    with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
        report(conn)
        monkeypatch.setattr(growth, "read", lambda conn, **_: conn.execute(
            "insert into accounts (name) values ('Never')"))
        with pytest.raises(psycopg.errors.ReadOnlySqlTransaction):
            report(conn)
