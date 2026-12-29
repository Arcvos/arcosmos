"""Identity sync's fast path gives what a full sync gives (identity.py, "The fast path").

Needs TEST_DATABASE_URL, a fixture database a sync has run on (`pnpm ingest fixture-load`). It
runs the real sync in a transaction that is rolled back, so the database is left as it was."""

import os
from contextlib import contextmanager

import psycopg
import pytest

from arcosmos_ingest import identity, releases

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")

# Everything a sync writes, but for ids of its own and the times.
WRITTEN = {
    "objects": "select id, canonical_name, object_type, object_type_catalog_id, ra_deg, dec_deg,"
               " coord_epoch, position_catalog_id, position_release_id, position_source_row,"
               " merged_into from astronomical_objects",
    "records": "select catalog_id, record_key, object_id, release_id, source_row, match_method,"
               " confidence from object_catalog_records",
    "identifiers": "select object_id, namespace, identifier, normalized, confidence, method,"
                   " source_catalog_id, source_release_id, source_row from object_identifiers",
    "relations": "select object_id, relation, related_object_id, confidence, method,"
                 " source_catalog_id, source_release_id, source_row from object_relations",
    "star objects": "select * from nearby.star_objects",
    "search names": "select * from name_lookup",
    "sky index": "select * from sky_index_fallback",
    "fast movers": "select * from sky_fast_movers",
}


@contextmanager
def undone(conn):
    """A transaction (or savepoint) that is always rolled back."""
    with conn.transaction(force_rollback=True):
        yield


@pytest.fixture
def db():
    with psycopg.connect(DATABASE_URL, autocommit=True) as conn, undone(conn):
        yield conn


def synced(conn, *, full, link_pending=False):
    """What the tables hold after a sync, and its stats."""
    with undone(conn):
        inputs, stats = identity._inputs(conn), {}
        plan = identity.Plan(fast=not full, link_pending=link_pending)
        identity._sync_objects(conn, inputs, plan, stats)
        if not plan.scoped:
            run_id = releases.start_job_run(conn, "test", "test", {})
            identity._refresh_served(conn, run_id, stats)
        stats["scoped"] = plan.scoped
        return {name: set(conn.execute(query).fetchall())
                for name, query in WRITTEN.items()}, stats


def assert_same(fast, full):
    for name in WRITTEN:
        assert fast[name] - full[name] == set(), f"only the fast sync has these {name}"
        assert full[name] - fast[name] == set(), f"only the full sync has these {name}"


def name_entries(conn):
    return identity._inputs(conn)[identity.NAMES_ID]["entries"].as_string(conn)


def add_name(conn, target, name, display=False, object_type=None):
    entries = name_entries(conn)
    conn.execute(f"insert into {entries} (object, name, display, object_type)"
                 " values (%s, %s, %s, %s)",
                 (target, name, display, object_type))


def test_nothing_changed(db):
    fast, stats = synced(db, full=False)
    assert stats["scoped"]
    assert stats["objects_with_changed_identifiers"] == 0
    assert_same(fast, synced(db, full=True)[0])


def test_edits_to_the_curated_names(db):
    entries = name_entries(db)
    # Dropped, respelled, retyped, and given to an object that had no name of ours.
    db.execute(f"delete from {entries} where object = 'NGC 6611'")
    db.execute(f"update {entries} set name = 'CRAB NEBULA' where name = 'Crab Nebula'")
    db.execute(f"update {entries} set object_type = null where object_type is not null")
    (plain, plain_id) = db.execute("""
        select b.main_id, r.object_id from simbad.basic b
        join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = b.oid::text
        where b.otype = '*' and b.main_id like 'HD %'
          and not exists (select 1 from object_identifiers i where i.object_id = r.object_id)
        order by b.oid limit 1""").fetchone()
    add_name(db, plain, "A Star Nobody Named", display=True, object_type="nebula")

    fast, stats = synced(db, full=False)
    assert stats["scoped"]
    assert stats["objects_with_changed_identifiers"] >= 3
    [named] = [o for o in fast["objects"] if o[0] == plain_id]
    assert named[1:3] == ("A Star Nobody Named", "nebula")
    assert "A Star Nobody Named" in {row[2] for row in fast["search names"]}
    assert_same(fast, synced(db, full=True)[0])


def test_a_name_that_is_also_a_jsdc_stars(db):
    # Once an object beside it has a star's JSDC name too, the name no longer tells which.
    star, neighbour = db.execute("""
        select r.record_key, b.main_id
        from object_catalog_records r
        join astronomical_objects o on o.id = r.object_id
        join astronomical_objects p on p.id <> o.id and p.merged_into is null
             and abs(p.dec_deg - o.dec_deg) < 0.1
             and abs(p.ra_deg - o.ra_deg) * cosd(o.dec_deg) < 0.1
        join object_catalog_records s on s.object_id = p.id and s.catalog_id = 'simbad'
        join simbad.basic b on b.oid = s.record_key::bigint
        where r.catalog_id = 'jsdc'
          and (select count(*) from simbad.ident i
               where i.normalized = normalize_identifier(b.main_id)) = 1
        order by 1, 2 limit 1""").fetchone()
    add_name(db, neighbour, star)
    fast, stats = synced(db, full=False)
    assert stats["scoped"] and stats["jsdc"]["ambiguous"] == [star]
    assert star not in {key for catalog, key, *_ in fast["records"] if catalog == "jsdc"}
    assert_same(fast, synced(db, full=True)[0])


def test_a_new_identifier_that_links_an_object_to_simbad(db):
    # CNS5's star, cut off from SIMBAD, is linked again by an identifier, which takes the
    # rest of the sync out of its scope.
    star = db.execute("""
        select r.object_id from object_catalog_records r
        where r.catalog_id = 'simbad' and r.match_method = 'shared_gaia_dr3'
          and exists (select 1 from object_catalog_records c
                      where c.object_id = r.object_id and c.catalog_id = 'cns5')
        order by 1 limit 1""").fetchone()[0]
    db.execute("delete from object_catalog_records where catalog_id = 'simbad' and object_id = %s",
               (star,))
    fast, stats = synced(db, full=False, link_pending=True)
    assert not stats["scoped"]
    assert stats["simbad"]["objects_linked"] == 1
    assert_same(fast, synced(db, full=True)[0])


def test_when_a_sync_may_be_fast(db):
    state = identity._state(db, identity._inputs(db))
    assert identity._plan(db, state, full=False).fast
    assert not identity._plan(db, state, full=True).fast
    for change in ({"code": "other"}, {"functions": "other"},
                   {"inputs": state["inputs"] | {"simbad": 0}}):
        plan = identity._plan(db, state | change, full=False)
        assert not plan.fast and plan.reason
    # A run that stopped after changing the objects leaves the search tables behind them.
    db.execute("update ingestion_runs set status = 'failed' where job = %s", (identity.JOB_NAME,))
    assert not identity._plan(db, state, full=False).fast


def test_a_changed_function_asks_for_a_full_sync(db):
    before = identity._state(db, identity._inputs(db))
    db.execute("create function a_new_rule() returns int language sql as 'select 1'")
    assert identity._state(db, identity._inputs(db))["functions"] != before["functions"]
