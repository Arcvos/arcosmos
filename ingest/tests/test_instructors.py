"""Approving instructors (arcosmos_ingest.instructors), against the real tables.

Each test's changes are rolled back. Skipped when TEST_DATABASE_URL isn't set, as
test_normalize_identifier.py says.
"""
from __future__ import annotations

import os
from uuid import uuid4

import psycopg
import pytest

from arcosmos_ingest.instructors import approve, listed, revoke
from arcosmos_ingest.plans import PlanError

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")


@pytest.fixture
def conn():
    with psycopg.connect(DATABASE_URL) as connection:
        yield connection
        connection.rollback()


@pytest.fixture
def account(conn) -> str:
    return conn.execute("insert into accounts (name) values ('Dr. Test') returning id::text"
                        ).fetchone()[0]


def test_approves_an_account_by_its_id(conn, account):
    made = approve(conn, account)
    assert (made.account_id, made.name, made.school, made.classes) == (account, "Dr. Test", None, 0)
    assert made in listed(conn)


def test_approving_again_changes_only_what_is_given(conn, account):
    approve(conn, account, name="Prof. Test", school="Test University")
    again = approve(conn, account, school="Another University")
    assert (again.name, again.school) == ("Prof. Test", "Another University")


def test_revoking_keeps_the_classes(conn, account):
    approve(conn, account)
    conn.execute("insert into lab_classes (account_id, name) values (%s, 'ASTR 102')", (account,))
    assert revoke(conn, account) == ("Dr. Test", True)
    assert revoke(conn, account) == ("Dr. Test", False)
    assert account not in [i.account_id for i in listed(conn)]
    assert approve(conn, account).classes == 1


def test_refuses_an_account_that_does_not_exist(conn):
    with pytest.raises(PlanError):
        approve(conn, str(uuid4()))
