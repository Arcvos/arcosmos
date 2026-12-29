"""Identity sync: canonical objects, their catalog records, identifiers and relations.

Runs as one transaction over the active releases and is safe to repeat:
  1. CNS5, as used by the active nearby-stars build: one object per CNS5 entry, with its
     CNS5, GJ, HIP and Gaia DR3 identifiers, plus Gaia IDs the build matched by position.
  2. NASA Exoplanet Archive hosts: attached to an existing object by a shared Gaia DR3
     source id, or else by HIP number or designation when exactly one object is the best
     candidate. Otherwise a host gets a new object.
  3. Planets: one object each, orbiting its host's object, named as the archive names it
     and as each established host designation plus the planet letter ('GJ 551 b').
     The Solar System compilation's bodies, when a release is active: one object each,
     orbiting the body the file names (the Sun is CNS5's object), but for the Sun's own
     entry, which links to CNS5's object by name. See _sync_solar_system.
  4. GCNS records are linked to objects that share their Gaia source id.
  5. SIMBAD, when a release is active (see _sync_simbad):
     a. merges: when SIMBAD merged an object into another, the successor joins the
        predecessor's object;
     b. objects that have identifiers but no SIMBAD object yet are linked to the one
        SIMBAD object that best shares them, if positions don't rule it out. Among equal
        scores one of the object's own type wins, and a planet's names also match
        SIMBAD's planets loosely (see _link_to_simbad);
     c. every other SIMBAD object gets an object of its own;
     d. SIMBAD's positions and coarse types fill in what other sources didn't set.
     SIMBAD's identifiers stay in simbad.ident; resolution and matching read them there.
  6. JMDC stars, when a release is active, are linked to the one object that carries
     their name (see _link_jmdc). JMDC creates no objects.
  7. JSDC stars, when a release is active, are linked to the one object that carries
     their name near their position (see _link_jsdc). JSDC creates no objects.
  8. The literature compilation's stars, when a release is active, are linked by name like
     JMDC's (see _link_literature).
  9. Hipparcos stars, when a release is active, are linked to the one object that carries
     their HIP number (see _link_hipparcos). Hipparcos creates no objects.
  10. The curated names, when a release is active: each entry's object is found by name like
     a literature star, its display name and aliases become its identifiers, and the few
     types set by hand replace SIMBAD's (see _link_names).
  11. Canonical names are recomputed from the best identifier each object has, SIMBAD's
     proper names included, with SIMBAD's main identifier as the fallback. A traditional
     name ('Aldebaran') beats another source's designation ('alf Tau'): see
     _set_canonical_names.

The curated names come right after SIMBAD in the code (step 10 before 6), so a star whose
name one of them shares links the same way however many syncs follow.

The fast path: most syncs follow an edit to a curated file, which can touch only objects
that have an identifier of our own, about 17,000 of 22 million. When everything else a sync
reads is as the last one left it (_plan), types, positions and canonical names are worked out
for those objects alone (temp table `scope`), the large star catalogs are linked again only
where a changed identifier is one of their names, and the tables the API searches change only
where these did. The result is the one a full sync gives (tests/test_identity_sync.py). When
in doubt it is a full sync, and `--full` asks for one.

Objects are never deleted or re-keyed. A record maps to the same object in every
release, and a source that stops asserting an identifier has it removed. When two
objects turn out to be one, the SIMBAD-only one is merged into the other: it keeps its
id, its catalog records move, and merged_into points at the object that remains.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from . import releases, sky_index
from .config import Config, ingest_version
from .db import connect, require_migrated
from .pgload import table_suffix
from .releases import IngestError
from .sources.cds_catalogs import CNS5, GCNS, HIPPARCOS, JMDC, JSDC
from .sources.literature import JOB as LITERATURE
from .sources.names import JOB as NAMES
from .sources.nasa_exoplanet_archive import JOB as NEA
from .sources.nearby_stars import JOB as NEARBY
from .sources.simbad import JOB as SIMBAD
from .sources.solar_system import JOB as SOLAR_SYSTEM

log = logging.getLogger(__name__)

JOB_NAME = "identity_sync"
NEA_ID = NEA.catalog.id
SIMBAD_ID = SIMBAD.catalog.id
# Lowest score at which an archive host joins an existing object by HIP or designation.
MIN_HOST_MATCH = 0.65
# A shared HIP number or designation is a slightly weaker link than a shared Gaia source.
SECONDARY_ID_FACTOR = 0.95
# Planet names built from a host designation and the planet letter.
DERIVED_PLANET_NAME_CONFIDENCE = 0.9
# Preference for canonical names, best first. Among equals: confidence, then shortest.
# A display name is chosen by hand in the curated names ('Westerlund 1-26' for a star whose
# SIMBAD main identifier is a 2MASS designation), so it comes before any other.
# SIMBAD's main identifier is its editors' choice, so it leads when it's a proper name
# ('NAME Proxima Centauri' over 'NAME Proxima'). A traditional name ('Aldebaran') beats
# another source's name that is really a designation ('alf Tau', the Exoplanet Archive's
# host name), which beats SIMBAD's other proper names ('Bergfors-6' for WASP-12). SIMBAD's
# designations that serve nearby stars as names (SIMBAD_NAME_DESIGNATIONS: 'Wolf 359',
# 'Ross 154', 'AD Leo') beat our catalogs' designations ('GJ 406'). A main identifier that
# is any other designation comes last. _set_canonical_names defines the kinds.
# SIMBAD namespaces whose designations people use as names, best first: Bayer and
# Flamsteed ('eps Eri', '61 Cyg A'), the Wolf and Ross proper-motion catalogs, then GCVS
# variable-star names ('AD Leo', 'EV Lac'). Each is a kind 'simbad:<namespace>'. A GCVS
# name that is only a number ('V1285 Aql') is 'simbad:variable_star_number', after HIP.
SIMBAD_NAME_DESIGNATIONS = ["bayer_flamsteed", "wolf", "ross", "variable_star"]
CANONICAL_NAME_ORDER = ["display_name", "simbad_main_name", "name", "simbad_traditional_name",
                        "name_designation", "simbad_name",
                        *(f"simbad:{n}" for n in SIMBAD_NAME_DESIGNATIONS),
                        "gj", "hd", "hip", "simbad:variable_star_number", "cns5", "gaia_dr3",
                        "tic", "gaia_dr2", "simbad_main"]
# Linking an object to a SIMBAD object by a shared identifier: identifiers below this
# confidence don't count, and the best match must reach it.
MIN_SIMBAD_LINK = 0.9
# A shared identifier with positions further apart than this is a false match. Generous,
# because positions can be decades apart in epoch and the fastest stars move arcminutes.
MAX_LINK_SEPARATION_ARCMIN = 10.0
# A planet's name matched by its letters and digits alone ('GJ 667 C b' to SIMBAD's
# 'GJ 667 Cb'), against SIMBAD's planets only. Slightly weaker than an exact match, which
# always wins; strong enough to link on its own (1 x 0.95 x 0.95 >= MIN_SIMBAD_LINK).
LOOSE_PLANET_NAME_FACTOR = 0.95
JMDC_ID = JMDC.catalog.id
# A JMDC star matched by the name its publication used (ID2) rather than the catalog's
# own normalised name (ID1).
JMDC_PUBLICATION_NAME_FACTOR = 0.95
# A JMDC star with a measurement flagged SINPE: the catalog says its SIMBAD identifier
# isn't precise enough, usually because the star is a component of a close double.
JMDC_IMPRECISE_FACTOR = 0.9
JSDC_ID = JSDC.catalog.id
LITERATURE_ID = LITERATURE.catalog.id
NAMES_ID = NAMES.catalog.id
# The namespaces of the curated names. Resolution finds any namespace. An alias's isn't in
# CANONICAL_NAME_ORDER, so it doesn't rename an object; a display name's leads it.
ALIAS_NAMESPACE = "popular_name"
DISPLAY_NAMESPACE = "display_name"
HIPPARCOS_ID = HIPPARCOS.catalog.id
SOLAR_SYSTEM_ID = SOLAR_SYSTEM.catalog.id


# The inputs whose every row a sync reads. A new release of any of them means a full sync.
# The rest (the curated files and JMDC) are small enough to be read whole on the fast path.
LARGE_INPUTS = ("nearby-stars", "cns5", "gcns", NEA_ID, "simbad", JSDC_ID, HIPPARCOS_ID)


@dataclass
class Plan:
    """How much a sync has to do."""
    fast: bool
    # Why it is a full one.
    reason: str = ""
    # The last sync changed identifiers of an object with no SIMBAD object, after its own
    # SIMBAD step, so one may match now.
    link_pending: bool = False
    # A fast sync linked or merged objects after all: the steps after it run in full.
    relinked: bool = False

    @property
    def scoped(self) -> bool:
        return self.fast and not self.relinked


def sync(cfg: Config, *, full: bool = False) -> dict[str, Any]:
    with connect(cfg.database_url, work_mem=cfg.work_mem) as conn:
        require_migrated(conn, cfg.migrations_dir)
        releases.lock_catalog(conn, "identity")
        run_id = releases.start_job_run(conn, JOB_NAME, ingest_version(), {})
        try:
            inputs = _inputs(conn)
            state = _state(conn, inputs)
            plan = _plan(conn, state, full=full)
            log.info("fast sync: only the curated files can have changed" if plan.fast
                     else f"full sync: {plan.reason}")
            stats: dict[str, Any] = {}
            with releases.publishing(conn, run_id):
                _sync_objects(conn, inputs, plan, stats)
                # Written with the objects it describes. _plan trusts it only once the run
                # has succeeded, so a run that stops before the tables below are refreshed
                # is followed by a full one.
                conn.execute("update ingestion_runs set details = details || %s where id = %s",
                             (Jsonb({"state": state | {"link_pending": _link_pending(conn)}}),
                              run_id))
            if not plan.scoped:
                _refresh_served(conn, run_id, stats)
            stats["mode"] = "fast" if plan.scoped else "full"
            releases.finish_run(conn, run_id, "succeeded", details={
                "inputs": {k: v["release_id"] for k, v in inputs.items()}, **stats})
            return stats
        except BaseException as exc:
            try:
                releases.finish_run(conn, run_id, "failed", error=f"{type(exc).__name__}: {exc}")
            except Exception:
                log.exception("could not record the failed run")
            raise


def _sync_objects(conn: psycopg.Connection, inputs: dict, plan: Plan,
                  stats: dict[str, Any]) -> None:
    """Everything that decides which objects exist and what they are, in one transaction."""
    _create_work_tables(conn, inputs)
    _sync_cns5(conn, inputs, stats)
    _sync_nea(conn, inputs, stats)
    if SOLAR_SYSTEM_ID in inputs:
        _sync_solar_system(conn, inputs, stats)
    _link_gcns(conn, inputs, stats)
    _clear_curated_types(conn, plan)
    if "simbad" in inputs:
        _sync_simbad(conn, inputs, plan, stats)
    if NAMES_ID in inputs:
        _link_names(conn, inputs, stats)
    if JMDC_ID in inputs:
        _link_jmdc(conn, inputs, stats)
    if JSDC_ID in inputs:
        _link_jsdc(conn, inputs, plan, stats)
    if LITERATURE_ID in inputs:
        _link_literature(conn, inputs, stats)
    if HIPPARCOS_ID in inputs:
        _link_hipparcos(conn, inputs, plan, stats)
    _set_canonical_names(conn, inputs, plan, stats)
    if plan.scoped:
        _refresh_served_in_scope(conn, inputs, stats)
    else:
        stats["totals"] = _totals(conn)


def _refresh_served(conn: psycopg.Connection, run_id: int, stats: dict[str, Any]) -> None:
    """The tables the API searches, from the objects just synced. Their refreshes change only
    the rows that differ, so requests never wait for one (db/migrations/0032)."""
    # A sync can add millions of rows (one object per SIMBAD object). Until the statistics
    # catch up, the planner takes these tables to be as small as before and picks plans that
    # scan them, so lookups by SIMBAD oid get slow.
    conn.execute("analyze astronomical_objects, object_catalog_records, "
                 "object_identifiers, object_relations")
    # Which object each nearby star stands for, read by the API's 3D searches
    # (db/migrations/0007). It follows the links just synced, so it's rebuilt here.
    with releases.publishing(conn, run_id):
        (stats["nearby_star_links"],) = conn.execute("select refresh_star_objects()").fetchone()
    log.info("nearby-stars links: %s", stats["nearby_star_links"])
    # Cone-search pixels for positions SIMBAD's own index misses (sky_index.py).
    with releases.publishing(conn, run_id):
        stats["sky_index_fallback"] = sky_index.refresh(conn)
    # The SIMBAD objects too fast for cross-match's widened search (db/migrations/0021).
    with releases.publishing(conn, run_id):
        (stats["sky_fast_movers"],) = conn.execute("select refresh_sky_fast_movers()").fetchone()
    log.info("fast movers: %s", stats["sky_fast_movers"])
    # Name-like identifiers by loose key, for resolution's loose match (db/migrations/0017).
    # They follow the identifiers just synced.
    with releases.publishing(conn, run_id):
        (stats["name_lookup"],) = conn.execute("select refresh_name_lookup()").fetchone()
    log.info("name lookup: %s names", stats["name_lookup"])


# --- The fast path --------------------------------------------------------------------

def _state(conn: psycopg.Connection, inputs: dict) -> dict[str, Any]:
    """What a sync's result depends on, apart from the small inputs: the large inputs'
    releases, this code, and the SQL functions it calls (all of the public schema's, so none
    can be forgotten). A migration that changes the synced rows themselves has to ask for a
    full sync: see "Object identity" in ingest/README.md."""
    code = hashlib.sha256()
    for path in (Path(__file__), Path(sky_index.__file__)):
        code.update(path.read_bytes().replace(b"\r\n", b"\n"))
    (functions,) = conn.execute("""
        select md5(string_agg(pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text))
        from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
          and not exists (select 1 from pg_depend d
                          where d.classid = 'pg_proc'::regclass and d.objid = p.oid
                            and d.deptype = 'e')
    """).fetchone()
    return {"inputs": {k: inputs[k]["release_id"] for k in LARGE_INPUTS if k in inputs},
            "code": code.hexdigest(), "functions": functions}


def _plan(conn: psycopg.Connection, state: dict[str, Any], *, full: bool) -> Plan:
    """Fast when the last sync that changed anything finished, from the same state."""
    if full:
        return Plan(False, "asked for")
    last = conn.execute("""
        select status, details->'state' from ingestion_runs
        where job = %s and jsonb_typeof(details->'state') = 'object'
        order by id desc limit 1
    """, (JOB_NAME,)).fetchone()
    if not last:
        return Plan(False, "no earlier sync says what it read")
    status, before = last
    if status != "succeeded":
        return Plan(False, "the last sync didn't finish")
    if before.get("inputs") != state["inputs"]:
        changed = [k for k in LARGE_INPUTS
                   if before.get("inputs", {}).get(k) != state["inputs"].get(k)]
        return Plan(False, f"new release of {', '.join(changed)}")
    for key, what in (("code", "the sync's code"), ("functions", "the database's functions")):
        if before.get(key) != state[key]:
            return Plan(False, f"{what} changed since the last one")
    return Plan(True, link_pending=before.get("link_pending", True))


def _extend_scope(conn: psycopg.Connection) -> None:
    """Add the objects that have identifiers of ours by now. Those that had one when the sync
    began stay, since one that lost its last goes back to what SIMBAD says of it."""
    conn.execute("""
        insert into scope select distinct object_id from object_identifiers
        on conflict do nothing
    """)
    conn.execute("analyze scope")


def _in_scope(plan: Plan, column: str) -> sql.SQL:
    """A condition keeping a scoped sync to its objects, and nothing for a full one."""
    return sql.SQL(f"and {column} in (select object_id from scope)" if plan.scoped else "")


def _link_pending(conn: psycopg.Connection) -> bool:
    (pending,) = conn.execute("""
        select exists (
            select 1 from changed_ids c
            where not exists (select 1 from object_catalog_records r
                              where r.object_id = c.object_id and r.catalog_id = %s))
    """, (SIMBAD_ID,)).fetchone()
    return pending


def _refresh_served_in_scope(conn: psycopg.Connection, inputs: dict,
                             stats: dict[str, Any]) -> None:
    """_refresh_served for a scoped sync: nearby stars' names, and the search names of the
    objects whose identifiers changed. A name can also hide another object's empty record
    (refresh_name_lookup), so objects that share a changed one are refreshed too. Nothing
    else those tables hold can have changed."""
    stats["nearby_stars_renamed"] = conn.execute("""
        update nearby.star_objects so set canonical_name = o.canonical_name
        from scope
        join astronomical_objects o on o.id = scope.object_id
        where so.object_id = o.id and so.canonical_name is distinct from o.canonical_name
    """).rowcount
    simbad_owners = sql.SQL("")
    if s := inputs.get("simbad"):
        simbad_owners = sql.SQL("""
            union
            select r.object_id from changed_ids c
            join {ident} i on i.normalized = c.normalized
            join object_catalog_records r on r.catalog_id = {simbad}
                                         and r.record_key = i.oidref::text
        """).format(ident=s["ident"], simbad=sql.Literal(SIMBAD_ID))
    (objects,) = conn.execute(sql.SQL("""
        select array_agg(object_id) from (
            select object_id from changed_ids
            union
            select i.object_id from changed_ids c
            join object_identifiers i on i.normalized = c.normalized
            {simbad_owners}) x
    """).format(simbad_owners=simbad_owners)).fetchone()
    if objects:
        (stats["name_lookup"],) = conn.execute(
            "select refresh_name_lookup(%s::uuid[])", (objects,)).fetchone()
    stats["objects_with_changed_identifiers"] = len(objects or [])
    log.info("search names refreshed for %d objects; %d nearby stars renamed",
             len(objects or []), stats["nearby_stars_renamed"])


def _inputs(conn: psycopg.Connection) -> dict[str, dict[str, Any]]:
    nearby = releases.active_release(conn, NEARBY.catalog.id)
    nea = releases.active_release(conn, NEA_ID)
    if not nearby or not nea:
        raise IngestError("Identity sync needs active nearby-stars and nasa-exoplanet-archive "
                          "releases. Run `pnpm ingest nea` and `pnpm ingest nearby-stars` first.")
    built_from = nearby["metadata"]["inputs"]

    def physical(schema: str, table: str, release_identifier: str) -> sql.Identifier:
        return sql.Identifier(schema, f"{table}_{table_suffix(release_identifier)}")

    inputs = {
        "nearby-stars": {
            "release_id": nearby["id"],
            "position_matches": nearby["metadata"].get("tables", {}).get("stars", {})
                                .get("position_matches", []),
        },
        "cns5": {
            "release_id": built_from["cns5"]["release_id"],
            "table": physical(CNS5.pg_schema, CNS5.tables[0].name,
                              built_from["cns5"]["release_identifier"]),
        },
        "gcns": {
            "release_id": built_from["gcns"]["release_id"],
            "table": physical(GCNS.pg_schema, GCNS.tables[0].name,
                              built_from["gcns"]["release_identifier"]),
        },
        NEA_ID: {
            "release_id": nea["id"],
            "table": physical(NEA.pg_schema, "pscomppars", nea["release_identifier"]),
        },
    }
    # SIMBAD is optional: without it, identity covers the hosted catalogs only.
    if simbad := releases.active_release(conn, SIMBAD_ID):
        inputs["simbad"] = {
            "release_id": simbad["id"],
            **{t: physical(SIMBAD.pg_schema, t, simbad["release_identifier"])
               for t in ("basic", "ident", "otypedef", "otypes", "merges")},
        }
    # JMDC is optional too. Its stars are found by name, so it links best with SIMBAD.
    if jmdc := releases.active_release(conn, JMDC_ID):
        inputs[JMDC_ID] = {
            "release_id": jmdc["id"],
            "table": physical(JMDC.pg_schema, JMDC.tables[0].name, jmdc["release_identifier"]),
        }
    # And JSDC, whose stars are found by name (SIMBAD's, from when the catalog was made).
    if jsdc := releases.active_release(conn, JSDC_ID):
        inputs[JSDC_ID] = {
            "release_id": jsdc["id"],
            "table": physical(JSDC.pg_schema, JSDC.tables[0].name, jsdc["release_identifier"]),
        }
    # And the literature compilation, whose stars are found by name, through SIMBAD.
    if lit := releases.active_release(conn, LITERATURE_ID):
        inputs[LITERATURE_ID] = {
            "release_id": lit["id"],
            "entries": physical(LITERATURE.pg_schema, "entries", lit["release_identifier"]),
        }
    # And the curated names, whose objects are found by name too.
    if names := releases.active_release(conn, NAMES_ID):
        inputs[NAMES_ID] = {
            "release_id": names["id"],
            "entries": physical(NAMES.pg_schema, "entries", names["release_identifier"]),
        }
    # So is Hipparcos, whose stars are found by HIP number, most of them through SIMBAD.
    if hip := releases.active_release(conn, HIPPARCOS_ID):
        inputs[HIPPARCOS_ID] = {
            "release_id": hip["id"],
            "table": physical(HIPPARCOS.pg_schema, HIPPARCOS.tables[0].name,
                              hip["release_identifier"]),
        }
    # And the Solar System compilation, whose bodies get objects of their own.
    if ss := releases.active_release(conn, SOLAR_SYSTEM_ID):
        inputs[SOLAR_SYSTEM_ID] = {
            "release_id": ss["id"],
            **{t: physical(SOLAR_SYSTEM.pg_schema, t, ss["release_identifier"])
               for t in ("bodies", "entries")},
        }
    return inputs


def _create_work_tables(conn: psycopg.Connection, inputs: dict) -> None:
    # Every identifier known for an object: those asserted in object_identifiers, and
    # SIMBAD's, which stay in the SIMBAD release table and reach objects through records.
    if "simbad" in inputs:
        conn.execute(sql.SQL("""
            create or replace temp view known_identifiers as
            select object_id, namespace, normalized, confidence, source_catalog_id
            from object_identifiers
            union all
            select r.object_id, s.namespace, s.normalized, r.confidence, r.catalog_id
            from {ident} s
            join object_catalog_records r on r.catalog_id = {simbad}
                                         and r.record_key = s.oidref::text
        """).format(ident=inputs["simbad"]["ident"], simbad=sql.Literal(SIMBAD_ID)))
    else:
        conn.execute("""
            create or replace temp view known_identifiers as
            select object_id, namespace, normalized, confidence, source_catalog_id
            from object_identifiers
        """)
    conn.execute("""
        create temp table merge_pairs (
            loser     uuid not null,
            survivor  uuid not null
        ) on commit drop
    """)
    conn.execute("""
        create temp table desired_ids (
            object_id          uuid not null,
            namespace          text not null,
            identifier         text not null,
            normalized         text generated always as (normalize_identifier(identifier)) stored,
            confidence         real not null,
            method             text not null,
            source_catalog_id  text not null,
            source_release_id  bigint,
            source_row         integer
        ) on commit drop
    """)
    # Identifiers this sync added, removed or changed, as others see them.
    conn.execute("""
        create temp table changed_ids (
            object_id   uuid not null,
            namespace   text not null,
            normalized  text not null
        ) on commit drop
    """)
    # The objects a scoped sync looks at (see "The fast path" above).
    conn.execute("create temp table scope (object_id uuid primary key) on commit drop")
    _extend_scope(conn)
    conn.execute("""
        create temp table desired_relations (
            object_id          uuid not null,
            relation           text not null,
            related_object_id  uuid not null,
            confidence         real not null,
            method             text not null,
            source_catalog_id  text not null,
            source_release_id  bigint,
            source_row         integer
        ) on commit drop
    """)


# --- Records and objects -------------------------------------------------------------

# For an insert into object_catalog_records of links that may exist: rewrites only those that
# changed. Most syncs change none, and there are 580,000.
UPDATE_CHANGED_LINKS = """
    on conflict (catalog_id, record_key) do update set
        object_id = excluded.object_id, release_id = excluded.release_id,
        source_row = excluded.source_row, match_method = excluded.match_method,
        confidence = excluded.confidence, last_seen_at = now()
    where (object_catalog_records.object_id, object_catalog_records.release_id,
           object_catalog_records.source_row, object_catalog_records.match_method,
           object_catalog_records.confidence)
          is distinct from (excluded.object_id, excluded.release_id, excluded.source_row,
                            excluded.match_method, excluded.confidence)
"""


def _create_missing_objects(conn: psycopg.Connection, *, catalog_id: str, source: str,
                            key: str, name: str, object_type: str, release_id: int) -> int:
    """Create an object and a record mapping for every source row whose key isn't mapped yet."""
    return conn.execute(sql.SQL("""
        with missing as (
            select gen_random_uuid() as object_id, s.source_row,
                   {key} as record_key, {name} as name, {object_type} as object_type
            from {source} s
            where not exists (select 1 from object_catalog_records r
                              where r.catalog_id = %(catalog)s and r.record_key = {key})
        ),
        new_objects as (
            insert into astronomical_objects
                (id, canonical_name, object_type, object_type_catalog_id)
            select object_id, name, object_type,
                   case when object_type is not null then %(catalog)s end
            from missing
        )
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(catalog)s, record_key, object_id, %(release)s, source_row, 'catalog_record', 1
        from missing
    """).format(key=sql.SQL(key), name=sql.SQL(name), object_type=sql.SQL(object_type),
                source=sql.Identifier(source)),
        {"catalog": catalog_id, "release": release_id}).rowcount


def _refresh_records(conn: psycopg.Connection, *, catalog_id: str, source: str, key: str,
                     release_id: int) -> None:
    """Point existing mappings at the rows of the current release."""
    conn.execute(sql.SQL("""
        update object_catalog_records r
        set release_id = %(release)s, source_row = s.source_row, last_seen_at = now()
        from {source} s
        where r.catalog_id = %(catalog)s and r.record_key = {key}
          and (r.release_id, r.source_row) is distinct from (%(release)s, s.source_row)
    """).format(source=sql.Identifier(source), key=sql.SQL(key)),
        {"catalog": catalog_id, "release": release_id})


def _update_positions(conn: psycopg.Connection, *, catalog_id: str, source: str, key: str,
                      epoch: str, release_id: int) -> None:
    """Positions of objects this catalog created, from the current release."""
    conn.execute(sql.SQL("""
        update astronomical_objects o
        set ra_deg = s.ra, dec_deg = s.dec, coord_frame = 'ICRS', coord_epoch = {epoch},
            position_catalog_id = %(catalog)s, position_release_id = %(release)s,
            position_source_row = s.source_row, updated_at = now()
        from {source} s
        join object_catalog_records r on r.catalog_id = %(catalog)s and r.record_key = {key}
        where o.id = r.object_id
          and r.match_method = 'catalog_record'
          and s.ra is not null and s.dec is not null
          and (o.position_catalog_id is null or o.position_catalog_id = %(catalog)s)
          and (o.ra_deg, o.dec_deg, o.coord_epoch, o.position_release_id, o.position_source_row)
              is distinct from (s.ra, s.dec, {epoch}, %(release)s, s.source_row)
    """).format(source=sql.Identifier(source), key=sql.SQL(key), epoch=sql.SQL(epoch)),
        {"catalog": catalog_id, "release": release_id})


# --- Applying what each source asserts ------------------------------------------------

def _apply_identifiers(conn: psycopg.Connection, sources: list[str]) -> dict[str, int]:
    removed = conn.execute("""
        with removed as (
            delete from object_identifiers i
            where i.source_catalog_id = any(%(sources)s)
              and not exists (
                  select 1 from desired_ids d
                  where d.object_id = i.object_id and d.namespace = i.namespace
                    and d.normalized = i.normalized
                    and d.source_catalog_id = i.source_catalog_id)
            returning i.object_id, i.namespace, i.normalized
        )
        insert into changed_ids select * from removed
    """, {"sources": sources}).rowcount
    # A new release gives every identifier a new release id, which changes nothing others see.
    (written,) = conn.execute("""
        with written as (
            insert into object_identifiers
                (object_id, namespace, identifier, confidence, method,
                 source_catalog_id, source_release_id, source_row)
            select distinct on (object_id, namespace, normalized, source_catalog_id)
                   object_id, namespace, identifier, confidence, method,
                   source_catalog_id, source_release_id, source_row
            from desired_ids
            where source_catalog_id = any(%(sources)s)
            order by object_id, namespace, normalized, source_catalog_id, confidence desc,
                     identifier
            on conflict (object_id, namespace, normalized, source_catalog_id) do update set
                identifier = excluded.identifier, confidence = excluded.confidence,
                method = excluded.method, source_release_id = excluded.source_release_id,
                source_row = excluded.source_row, updated_at = now()
            where (object_identifiers.identifier, object_identifiers.confidence,
                   object_identifiers.method, object_identifiers.source_release_id,
                   object_identifiers.source_row)
                  is distinct from (excluded.identifier, excluded.confidence, excluded.method,
                                    excluded.source_release_id, excluded.source_row)
            returning new.object_id, new.namespace, new.normalized,
                      (old.identifier, old.confidence)
                          is distinct from (new.identifier, new.confidence) as changed
        ),
        noted as (
            insert into changed_ids
            select object_id, namespace, normalized from written where changed
        )
        select count(*) from written
    """, {"sources": sources}).fetchone()
    return {"identifiers_removed": removed, "identifiers_written": written}


def _apply_relations(conn: psycopg.Connection, sources: list[str]) -> dict[str, int]:
    removed = conn.execute("""
        delete from object_relations o
        where o.source_catalog_id = any(%(sources)s)
          and not exists (
              select 1 from desired_relations d
              where (d.object_id, d.relation, d.related_object_id, d.source_catalog_id)
                  = (o.object_id, o.relation, o.related_object_id, o.source_catalog_id))
    """, {"sources": sources}).rowcount
    written = conn.execute("""
        insert into object_relations
            (object_id, relation, related_object_id, confidence, method,
             source_catalog_id, source_release_id, source_row)
        select distinct on (object_id, relation, related_object_id, source_catalog_id)
               object_id, relation, related_object_id, confidence, method,
               source_catalog_id, source_release_id, source_row
        from desired_relations
        where source_catalog_id = any(%(sources)s)
        order by object_id, relation, related_object_id, source_catalog_id, confidence desc
        on conflict (object_id, relation, related_object_id, source_catalog_id) do update set
            confidence = excluded.confidence, method = excluded.method,
            source_release_id = excluded.source_release_id, source_row = excluded.source_row
        where (object_relations.confidence, object_relations.method,
               object_relations.source_release_id, object_relations.source_row)
              is distinct from (excluded.confidence, excluded.method,
                                excluded.source_release_id, excluded.source_row)
    """, {"sources": sources}).rowcount
    return {"relations_removed": removed, "relations_written": written}


# --- 1. CNS5 --------------------------------------------------------------------------

def _sync_cns5(conn: psycopg.Connection, inputs: dict, stats: dict) -> None:
    release = inputs["cns5"]["release_id"]
    conn.execute(sql.SQL("""
        create temp table cns5_src on commit drop as
        select c.source_row, c."CNS5" as cns5_id, nullif(c."GJ", '') as gj,
               nullif(c."Comp", '') as comp, nullif(rtrim(c."GJp", '.'), '') as gjp,
               c."P?" = 1 as is_primary, c."HIP" as hip, c."GaiaDR3" as gaia,
               c."Epoch" as epoch, c."RAdeg" as ra, c."DEdeg" as dec
        from {table} c
    """).format(table=inputs["cns5"]["table"]))

    key = "s.cns5_id::text"
    created = _create_missing_objects(
        conn, catalog_id="cns5", source="cns5_src", key=key, name="'CNS5 ' || s.cns5_id",
        object_type="case when s.cns5_id = 0 then 'star' end", release_id=release)
    _refresh_records(conn, catalog_id="cns5", source="cns5_src", key=key, release_id=release)
    _update_positions(conn, catalog_id="cns5", source="cns5_src", key=key, epoch="s.epoch",
                      release_id=release)

    # GJ numbers of 10000 and up are CNS5's own numbering, not Gliese-Jahreiss numbers.
    # A component suffix belongs to the GJ designation only when the system is the
    # star's own GJ number (Proxima is GJ 551, component C of the GJ 559 system).
    # A HIP number shared within a system belongs to the row Hipparcos measured.
    conn.execute("""
        insert into desired_ids (object_id, namespace, identifier, confidence, method,
                                 source_catalog_id, source_release_id, source_row)
        select r.object_id, x.namespace, x.identifier, x.confidence, x.method,
               'cns5', %(release)s, s.source_row
        from cns5_src s
        join object_catalog_records r on r.catalog_id = 'cns5' and r.record_key = s.cns5_id::text
        left join (
            select hip, count(*) as n, count(*) filter (where epoch = 1991.25) as n_hipparcos
            from cns5_src where hip is not null group by hip
        ) h on h.hip = s.hip
        cross join lateral (
            select case when s.gj ~ '^\\d+(\\.\\d+)?$' then s.gj::numeric < 10000 else false end
                       as is_gj,
                   s.comp is not null and (s.gjp is null or s.gjp = s.gj) as own_system,
                   h.n = 1 or (h.n_hipparcos = 1 and s.epoch = 1991.25) as hip_is_own
        ) g
        cross join lateral (values
            ('cns5', 'CNS5 ' || s.cns5_id, 1.0, 'catalog_record'),
            ('name', case when s.cns5_id = 0 then 'Sun' end, 1.0, 'catalog_record'),
            ('gaia_dr3', 'Gaia DR3 ' || s.gaia, 1.0, 'catalog_record'),
            ('gj', case when g.is_gj then 'GJ ' || s.gj
                        || case when g.own_system then ' ' || s.comp else '' end end,
                   1.0, 'catalog_record'),
            ('gj', case when g.is_gj and g.own_system and s.is_primary then 'GJ ' || s.gj end,
                   0.7, 'system_designation_for_primary'),
            ('hip', 'HIP ' || s.hip,
                    case when g.hip_is_own then 1.0 else 0.5 end,
                    case when g.hip_is_own then 'catalog_record' else 'shared_within_system' end)
        ) as x(namespace, identifier, confidence, method)
        where x.identifier is not null
    """, {"release": release})

    # Gaia sources the nearby-stars build matched to CNS5 entries by position.
    conn.execute("""
        insert into desired_ids (object_id, namespace, identifier, confidence, method,
                                 source_catalog_id, source_release_id, source_row)
        select r.object_id, 'gaia_dr3', 'Gaia DR3 ' || m.gaia_dr3_source_id, 0.95,
               'position_match', 'nearby-stars', %(release)s, null
        from jsonb_to_recordset(%(matches)s) as m(cns5_id integer, gaia_dr3_source_id bigint)
        join object_catalog_records r on r.catalog_id = 'cns5' and r.record_key = m.cns5_id::text
    """, {"release": inputs["nearby-stars"]["release_id"],
          "matches": Jsonb(inputs["nearby-stars"]["position_matches"])})

    stats["cns5"] = {"objects_created": created,
                     **_apply_identifiers(conn, ["cns5", "nearby-stars"])}
    log.info("cns5: %s", stats["cns5"])


# --- 2 and 3. Exoplanet Archive hosts and planets -------------------------------------

def _sync_nea(conn: psycopg.Connection, inputs: dict, stats: dict) -> None:
    release = inputs[NEA_ID]["release_id"]
    params = {"nea": NEA_ID, "release": release}
    conn.execute(sql.SQL("""
        create temp table nea_rows on commit drop as
        select source_row, pl_name, pl_letter, hostname, hd_name, hip_name, tic_id,
               gaia_dr2_id, gaia_dr3_id, ra, dec, sy_dist
        from {table}
    """).format(table=inputs[NEA_ID]["table"]))
    conn.execute("""
        create temp table nea_hosts on commit drop as
        select distinct on (hostname) source_row, hostname, hd_name, hip_name, tic_id,
               gaia_dr2_id, gaia_dr3_id, ra, dec, sy_dist
        from nea_rows order by hostname, source_row
    """)

    # Candidate objects for hosts not mapped yet. A Gaia DR3 id can match any source,
    # including an earlier archive host (a renamed host keeps its object). HIP numbers
    # and names only match other catalogs (SIMBAD included), so two archive hosts never
    # merge on them.
    conn.execute("""
        create temp table host_candidates on commit drop as
        select hostname, object_id, max(score) as score,
               (array_agg(namespace order by score desc, namespace))[1] as via
        from (
            select h.hostname, i.object_id, i.namespace,
                   i.confidence * case when k.ns = 'gaia_dr3' then 1 else %(factor)s end
                       as score
            from nea_hosts h
            cross join lateral (values ('gaia_dr3', h.gaia_dr3_id), ('hip', h.hip_name),
                                       ('hd', h.hd_name), ('name', h.hostname)) as k(ns, ident)
            join known_identifiers i on i.normalized = normalize_identifier(k.ident)
            where k.ident is not null
              and not exists (select 1 from object_catalog_records r
                              where r.catalog_id = %(nea)s
                                and r.record_key = 'host:' || h.hostname)
              and (i.source_catalog_id <> %(nea)s
                   or (k.ns = 'gaia_dr3' and i.namespace = 'gaia_dr3'))
        ) scored
        group by hostname, object_id
    """, {**params, "factor": SECONDARY_ID_FACTOR})
    matched = conn.execute("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(nea)s, 'host:' || h.hostname, c.object_id, %(release)s, h.source_row,
               'shared_' || c.via, c.score
        from nea_hosts h
        join (
            select hostname, object_id, score, via,
                   rank() over (partition by hostname order by score desc) as rk,
                   count(*) over (partition by hostname, score) as n_at_score
            from host_candidates
        ) c on c.hostname = h.hostname
        where c.rk = 1 and c.n_at_score = 1 and c.score >= %(min)s
    """, {**params, "min": MIN_HOST_MATCH}).rowcount

    host_key = "'host:' || s.hostname"
    hosts_created = _create_missing_objects(
        conn, catalog_id=NEA_ID, source="nea_hosts", key=host_key, name="s.hostname",
        object_type="null", release_id=release)
    _refresh_records(conn, catalog_id=NEA_ID, source="nea_hosts", key=host_key,
                     release_id=release)
    # The archive doesn't state an epoch for its positions.
    _update_positions(conn, catalog_id=NEA_ID, source="nea_hosts", key=host_key,
                      epoch="null::double precision", release_id=release)

    planet_key = "'planet:' || s.pl_name"
    planets_created = _create_missing_objects(
        conn, catalog_id=NEA_ID, source="nea_rows", key=planet_key, name="s.pl_name",
        object_type="'planet'", release_id=release)
    _refresh_records(conn, catalog_id=NEA_ID, source="nea_rows", key=planet_key,
                     release_id=release)

    # Host identifiers. They are as certain as the host's link to its object.
    conn.execute("""
        insert into desired_ids (object_id, namespace, identifier, confidence, method,
                                 source_catalog_id, source_release_id, source_row)
        select r.object_id, x.namespace, x.identifier, r.confidence, 'catalog_record',
               %(nea)s, %(release)s, h.source_row
        from nea_hosts h
        join object_catalog_records r on r.catalog_id = %(nea)s
                                     and r.record_key = 'host:' || h.hostname
        cross join lateral (values ('name', h.hostname), ('hd', h.hd_name), ('hip', h.hip_name),
                                   ('tic', h.tic_id), ('gaia_dr2', h.gaia_dr2_id),
                                   ('gaia_dr3', h.gaia_dr3_id)) as x(namespace, identifier)
        where x.identifier is not null
    """, params)
    # Planet names, then the same planet under each established host designation.
    conn.execute("""
        insert into desired_ids (object_id, namespace, identifier, confidence, method,
                                 source_catalog_id, source_release_id, source_row)
        select r.object_id, 'name', p.pl_name, 1.0, 'catalog_record',
               %(nea)s, %(release)s, p.source_row
        from nea_rows p
        join object_catalog_records r on r.catalog_id = %(nea)s
                                     and r.record_key = 'planet:' || p.pl_name
    """, params)
    # The hosts' designations in an indexed table: the planner takes the planets below for one
    # row, and would read every identifier again for each of them.
    conn.execute("""
        create temp table nea_host_names on commit drop as
        select object_id, identifier from object_identifiers
        where source_catalog_id <> %(nea)s
          and namespace in ('name', 'gj', 'hd', 'hip') and confidence >= 0.9
        union all
        select object_id, identifier from desired_ids
        where source_catalog_id = %(nea)s
          and namespace in ('name', 'gj', 'hd', 'hip') and confidence >= 0.9
    """, params)
    conn.execute("create index on nea_host_names (object_id)")
    conn.execute("analyze nea_host_names")
    conn.execute("""
        insert into desired_ids (object_id, namespace, identifier, confidence, method,
                                 source_catalog_id, source_release_id, source_row)
        select pr.object_id, 'name', host_id.identifier || ' ' || p.pl_letter, %(confidence)s,
               'host_designation_plus_letter', %(nea)s, %(release)s, p.source_row
        from nea_rows p
        join object_catalog_records pr on pr.catalog_id = %(nea)s
                                      and pr.record_key = 'planet:' || p.pl_name
        join object_catalog_records hr on hr.catalog_id = %(nea)s
                                      and hr.record_key = 'host:' || p.hostname
        join nea_host_names host_id on host_id.object_id = hr.object_id
        where p.pl_letter is not null
    """, {**params, "confidence": DERIVED_PLANET_NAME_CONFIDENCE})
    conn.execute("""
        insert into desired_relations (object_id, relation, related_object_id, confidence,
                                       method, source_catalog_id, source_release_id, source_row)
        select pr.object_id, 'orbits', hr.object_id, hr.confidence, 'catalog_record',
               %(nea)s, %(release)s, p.source_row
        from nea_rows p
        join object_catalog_records pr on pr.catalog_id = %(nea)s
                                      and pr.record_key = 'planet:' || p.pl_name
        join object_catalog_records hr on hr.catalog_id = %(nea)s
                                      and hr.record_key = 'host:' || p.hostname
    """, params)

    (unmatched_nearby,) = conn.execute("""
        select count(*) from nea_hosts h
        join object_catalog_records r on r.catalog_id = %(nea)s
                                     and r.record_key = 'host:' || h.hostname
        where r.match_method = 'catalog_record' and h.sy_dist < 25
    """, params).fetchone()
    stats[NEA_ID] = {
        "hosts_matched_to_existing_objects": matched,
        "hosts_created": hosts_created,
        "hosts_within_25pc_without_a_match": unmatched_nearby,
        "planets_created": planets_created,
        **_apply_identifiers(conn, [NEA_ID]),
        **_apply_relations(conn, [NEA_ID]),
    }
    log.info("%s: %s", NEA_ID, stats[NEA_ID])


def _sync_solar_system(conn: psycopg.Connection, inputs: dict, stats: dict) -> None:
    """The Solar System compilation's bodies: an object each, named and typed as the file
    says, orbiting the body it names.

    No other catalog lists the planets (SIMBAD leaves out the Solar System), so each body
    that orbits another gets an object of its own, keyed by its name, as an archive planet
    does; _link_to_simbad leaves them out, since any SIMBAD object sharing a name would be a
    namesake. A body's `orbits` names another body of the file, else the one object an
    identifier of another catalog names so. A body whose `orbits` names no single object is
    logged, and gets no relation.

    A body that orbits nothing, the Sun, is another catalog's object (CNS5's, named "Sun"):
    its record links to the one object an identifier of another catalog names so, as a
    literature star's does (_link_literature), so its values join that object's. Its object
    keeps its own name and type. One that names no single object is logged, and linked to
    nothing.
    """
    ss = inputs[SOLAR_SYSTEM_ID]
    release = ss["release_id"]
    params = {"ss": SOLAR_SYSTEM_ID, "release": release, "min": MIN_SIMBAD_LINK}
    conn.execute(sql.SQL("""
        create temp table solar_bodies on commit drop as
        select source_row, name, type, orbits from {bodies}
    """).format(bodies=ss["bodies"]))
    conn.execute("""
        create temp table solar_orbiting on commit drop as
        select * from solar_bodies where orbits is not null
    """)

    # The bodies that orbit nothing: other catalogs' objects, found by name.
    conn.execute("""
        create temp table solar_links on commit drop as
        with candidates as (
            select distinct s.name, s.source_row, coalesce(o.merged_into, o.id) as object_id
            from solar_bodies s
            join object_identifiers i on i.normalized = normalize_identifier(s.name)
            join astronomical_objects o on o.id = i.object_id
            where s.orbits is null
              and i.confidence >= %(min)s and i.source_catalog_id <> %(ss)s
        )
        select name, source_row, (array_agg(object_id))[1] as object_id, count(*) as objects
        from candidates
        group by name, source_row
    """, params)
    conn.execute("""
        delete from object_catalog_records r
        using solar_bodies s
        where r.catalog_id = %(ss)s and r.record_key = s.name and s.orbits is null
          and not exists (select 1 from solar_links l
                          where l.name = s.name and l.objects = 1 and l.object_id = r.object_id)
    """, params)
    linked = conn.execute("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(ss)s, name, object_id, %(release)s, source_row, 'catalog_name', 1
        from solar_links
        where objects = 1
    """ + UPDATE_CHANGED_LINKS, params).rowcount
    unlinked = [r[0] for r in conn.execute("""
        select s.name from solar_bodies s
        where s.orbits is null
          and not exists (select 1 from solar_links l where l.name = s.name and l.objects = 1)
        order by s.name""")]

    created = _create_missing_objects(
        conn, catalog_id=SOLAR_SYSTEM_ID, source="solar_orbiting", key="s.name",
        name="s.name", object_type="s.type", release_id=release)
    _refresh_records(conn, catalog_id=SOLAR_SYSTEM_ID, source="solar_orbiting", key="s.name",
                     release_id=release)
    # The file says what each body it made an object for is, unless another catalog typed
    # that object first.
    retyped = conn.execute("""
        update astronomical_objects o
        set object_type = s.type, object_type_catalog_id = %(ss)s, updated_at = now()
        from solar_orbiting s
        join object_catalog_records r on r.catalog_id = %(ss)s and r.record_key = s.name
        where o.id = r.object_id
          and (o.object_type_catalog_id is null or o.object_type_catalog_id = %(ss)s)
          and o.object_type is distinct from s.type
    """, params).rowcount
    conn.execute("""
        insert into desired_ids (object_id, namespace, identifier, confidence, method,
                                 source_catalog_id, source_release_id, source_row)
        select r.object_id, 'name', s.name, 1.0, 'catalog_record', %(ss)s, %(release)s,
               s.source_row
        from solar_orbiting s
        join object_catalog_records r on r.catalog_id = %(ss)s and r.record_key = s.name
    """, params)

    conn.execute("""
        create temp table solar_parents on commit drop as
        with own as (
            select s.name, r.object_id
            from solar_bodies s
            join solar_bodies p on normalize_identifier(p.name) = normalize_identifier(s.orbits)
            join object_catalog_records r on r.catalog_id = %(ss)s and r.record_key = p.name
        ),
        named as (
            select s.name, coalesce(o.merged_into, o.id) as object_id
            from solar_bodies s
            join object_identifiers i on i.normalized = normalize_identifier(s.orbits)
            join astronomical_objects o on o.id = i.object_id
            where i.confidence >= %(min)s and i.source_catalog_id <> %(ss)s
              and not exists (select 1 from own where own.name = s.name)
        ),
        candidates as (
            select name, object_id from own
            union
            select name, object_id from named
        )
        select name, (array_agg(object_id))[1] as object_id, count(*) as objects
        from candidates
        group by name
    """, params)
    conn.execute("""
        insert into desired_relations (object_id, relation, related_object_id, confidence,
                                       method, source_catalog_id, source_release_id, source_row)
        select r.object_id, 'orbits', p.object_id, 1.0, 'catalog_record', %(ss)s, %(release)s,
               s.source_row
        from solar_bodies s
        join solar_parents p on p.name = s.name and p.objects = 1
        join object_catalog_records r on r.catalog_id = %(ss)s and r.record_key = s.name
    """, params)
    orphans = [r[0] for r in conn.execute("""
        select s.name from solar_orbiting s
        where not exists (select 1 from solar_parents p where p.name = s.name and p.objects = 1)
        order by s.name""")]
    stats[SOLAR_SYSTEM_ID] = {
        "objects_created": created,
        "objects_retyped": retyped,
        "linked_to_other_catalogs_objects": linked,
        "not_linked": unlinked,
        "without_a_parent": orphans,
        **_apply_identifiers(conn, [SOLAR_SYSTEM_ID]),
        **_apply_relations(conn, [SOLAR_SYSTEM_ID]),
    }
    if orphans:
        log.warning("solar-system: bodies whose `orbits` names no single object: %s", orphans)
    if unlinked:
        log.warning("solar-system: bodies that orbit nothing whose name names no single "
                    "object: %s", unlinked)
    log.info("%s: %s", SOLAR_SYSTEM_ID, stats[SOLAR_SYSTEM_ID])


# --- 4. GCNS --------------------------------------------------------------------------

def _link_gcns(conn: psycopg.Connection, inputs: dict, stats: dict) -> None:
    linked = conn.execute(sql.SQL("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select 'gcns', g."GaiaEDR3"::text, i.object_id, %(release)s, g.source_row,
               'shared_gaia_dr3', i.confidence
        from (
            select distinct on (gaia_id) object_id, confidence, gaia_id
            from (select object_id, confidence,
                         substring(identifier from '(\\d+)$')::bigint as gaia_id
                  from object_identifiers
                  where namespace = 'gaia_dr3' and confidence >= 0.95) ids
            order by gaia_id, confidence desc
        ) i
        join {gcns} g on g."GaiaEDR3" = i.gaia_id
    """ + UPDATE_CHANGED_LINKS).format(gcns=inputs["gcns"]["table"]),
        {"release": inputs["gcns"]["release_id"]}).rowcount
    stats["gcns"] = {"links_written": linked}
    log.info("gcns: %s", stats["gcns"])


# --- 5. SIMBAD ------------------------------------------------------------------------

# Objects with nothing but SIMBAD records: safe to merge into another object, since no
# other source's identifiers or relations point at them.
SIMBAD_ONLY = """
    not exists (select 1 from object_catalog_records x
                where x.object_id = {o}.id and x.catalog_id <> 'simbad')
    and not exists (select 1 from object_identifiers x where x.object_id = {o}.id)
    and not exists (select 1 from object_relations x
                    where x.object_id = {o}.id or x.related_object_id = {o}.id)
"""


def _sync_simbad(conn: psycopg.Connection, inputs: dict, plan: Plan, stats: dict) -> None:
    s = inputs["simbad"]
    params = {"release": s["release_id"], "simbad": SIMBAD_ID}
    result: dict[str, int] = {}
    result |= _follow_simbad_merges(conn, s, params)
    # Linking reads SIMBAD's planets and every object without a SIMBAD object. On the fast path
    # it can find something new only for an identifier that is new since it last ran.
    (changed, gaia_changed) = conn.execute("""
        select count(*) > 0, coalesce(bool_or(namespace = 'gaia_dr3'), false) from changed_ids
    """).fetchone()
    if not plan.fast or plan.link_pending or changed:
        result |= _link_to_simbad(conn, s, params)
    if plan.fast and (gaia_changed or result.get("objects_linked")
                      or result["successors_joined_predecessor"]
                      or result["objects_merged_after_simbad_merge"]):
        log.info("objects were linked or merged, so the rest of the sync runs in full")
        plan.relinked = True
    _extend_scope(conn)
    if not plan.scoped:
        result["objects_created"] = _create_simbad_objects(conn, s, params)
    result |= _apply_simbad_properties(conn, s, plan, params)
    if plan.scoped:
        stats["simbad"] = result
        log.info("simbad: %s", result)
        return
    (result["records_no_longer_in_simbad"],) = conn.execute(sql.SQL("""
        select count(*) from object_catalog_records r
        where r.catalog_id = %(simbad)s
          and not exists (select 1 from {basic} b where b.oid = r.record_key::bigint)
    """).format(basic=s["basic"]), params).fetchone()
    stats["simbad"] = result
    log.info("simbad: %s", result)


def _merge_objects(conn: psycopg.Connection) -> int:
    """Merge each loser in temp table merge_pairs into its survivor.

    Losers are SIMBAD-only objects. A loser keeps its id with merged_into set, and its
    catalog records move to the survivor. Chains (A into B, B into C) resolve to the end.
    """
    for _ in range(20):
        if not conn.execute("""
            update merge_pairs p set survivor = q.survivor from merge_pairs q
            where p.survivor = q.loser and q.survivor <> p.loser
        """).rowcount:
            break
    conn.execute("""
        update merge_pairs p set survivor = o.merged_into from astronomical_objects o
        where o.id = p.survivor and o.merged_into is not null
    """)
    conn.execute("""
        delete from merge_pairs p
        where p.loser = p.survivor
           or exists (select 1 from merge_pairs q where q.loser = p.survivor)
           or exists (select 1 from merge_pairs q
                      where q.loser = p.loser and q.survivor < p.survivor)
    """)
    conn.execute("""
        update object_catalog_records r set object_id = p.survivor
        from merge_pairs p where r.object_id = p.loser
    """)
    conn.execute("""
        update astronomical_objects o set merged_into = p.survivor, updated_at = now()
        from merge_pairs p where o.merged_into = p.loser
    """)
    merged = conn.execute("""
        update astronomical_objects o set merged_into = p.survivor, updated_at = now()
        from merge_pairs p where o.id = p.loser
    """).rowcount
    conn.execute("truncate merge_pairs")
    return merged


def _follow_simbad_merges(conn: psycopg.Connection, s: dict, params: dict) -> dict[str, int]:
    """When SIMBAD merged an object into another, its successor joins the same object."""
    conn.execute(sql.SQL("""
        create temp table simbad_successors on commit drop as
        with recursive chain as (
            select m.old_oid, m.new_oid as oid, 1 as depth
            from {merges} m where m.new_oid is not null
            union all
            select c.old_oid, m.new_oid, c.depth + 1
            from chain c join {merges} m on m.old_oid = c.oid
            where m.new_oid is not null and c.depth < 20
        )
        select distinct on (c.old_oid) c.old_oid, c.oid as new_oid
        from chain c
        where exists (select 1 from {basic} b where b.oid = c.oid)
        order by c.old_oid, c.depth desc
    """).format(merges=s["merges"], basic=s["basic"]))

    taken_over = conn.execute("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select distinct on (m.new_oid) %(simbad)s, m.new_oid::text, r.object_id, %(release)s,
               null, 'simbad_merge', r.confidence
        from simbad_successors m
        join object_catalog_records r on r.catalog_id = %(simbad)s
                                     and r.record_key = m.old_oid::text
        where not exists (select 1 from object_catalog_records x
                          where x.catalog_id = %(simbad)s and x.record_key = m.new_oid::text)
        order by m.new_oid, r.first_seen_at
    """, params).rowcount

    # Predecessor and successor already on different objects: merge the SIMBAD-only one.
    pairs = conn.execute(sql.SQL("""
        insert into merge_pairs (loser, survivor)
        select distinct case when {a_only} then a.id else b.id end,
                        case when {a_only} then b.id else a.id end
        from simbad_successors m
        join object_catalog_records ra on ra.catalog_id = %(simbad)s
                                      and ra.record_key = m.old_oid::text
        join object_catalog_records rb on rb.catalog_id = %(simbad)s
                                      and rb.record_key = m.new_oid::text
        join astronomical_objects a on a.id = ra.object_id and a.merged_into is null
        join astronomical_objects b on b.id = rb.object_id and b.merged_into is null
        where a.id <> b.id and (({a_only}) or ({b_only}))
    """).format(a_only=sql.SQL(SIMBAD_ONLY.format(o="a")),
                b_only=sql.SQL(SIMBAD_ONLY.format(o="b"))), params).rowcount
    merged = _merge_objects(conn)
    return {"successors_joined_predecessor": taken_over, "objects_merged_after_simbad_merge":
            merged, "merge_conflicts": pairs - merged}


def _link_to_simbad(conn: psycopg.Connection, s: dict, params: dict) -> dict[str, int]:
    """Link objects that lack a SIMBAD object to the one that best shares their identifiers.

    Scored like archive hosts: identifier confidence, times 0.95 unless it's a Gaia id.
    Each object takes its single best SIMBAD object, and each SIMBAD object its single
    best claimant; ties link nothing. A SIMBAD object that already had an object of its
    own (created before the other source arrived) has that object merged in.

    Among equal scores, a SIMBAD object of the object's own type wins. Names compare
    without case, so the archive's planet 'WASP-49 b' shares its name with SIMBAD's planet
    'WASP-49b' and with the star 'WASP-49B'. Without this, about 260 planets tied, linked
    to nothing, and stayed apart from SIMBAD's record of them. Only an object typed before
    SIMBAD is read can prefer a type, which so far means the archive's planets.

    A planet's names are also matched by their letters and digits alone against SIMBAD's
    planets (LOOSE_PLANET_NAME_FACTOR), since SIMBAD writes a planet of a binary's
    component without a space ('GJ 667 Cb', the archive's 'GJ 667 C b'), which
    normalize_identifier keeps apart.
    """
    conn.execute(sql.SQL("""
        create temp table simbad_links on commit drop as
        with unlinked as (
            select o.id, o.object_type, o.ra_deg, o.dec_deg from astronomical_objects o
            where o.merged_into is null
              and exists (select 1 from object_identifiers i where i.object_id = o.id)
              and not exists (
                  select 1 from object_catalog_records r
                  join {basic} b on b.oid = r.record_key::bigint
                  where r.object_id = o.id and r.catalog_id = %(simbad)s)
              -- SIMBAD has no Solar System bodies: a SIMBAD object named "Mars" isn't one.
              and not exists (
                  select 1 from object_catalog_records r
                  where r.object_id = o.id and r.catalog_id = {solar})
        ),
        simbad_planet_names as (
            select s.oidref, loose_key(s.id) as loose
            from {basic} b
            join {otypedef} d on d.otype = b.otype
            join {ident} s on s.oidref = b.oid
            where simbad_candidate_type(d.path) = 'planet'
        ),
        shared as (
            select u.id as object_id, s.oidref as oid, 'shared_' || i.namespace as method,
                   i.confidence * case when i.namespace in ('gaia_dr3', 'gaia_dr2')
                                       then 1 else %(factor)s end as score
            from unlinked u
            join object_identifiers i on i.object_id = u.id and i.confidence >= %(min)s
            join {ident} s on s.normalized = i.normalized
            union all
            select u.id, p.oidref, 'loose_' || i.namespace,
                   i.confidence * %(factor)s * %(loose)s
            from unlinked u
            join object_identifiers i on i.object_id = u.id and i.confidence >= %(min)s
            join simbad_planet_names p on p.loose = loose_key(i.identifier)
            where u.object_type = 'planet'
        ),
        candidates as (
            select m.object_id, m.oid, max(m.score) as score,
                   (array_agg(m.method order by m.score desc, m.method))[1] as method,
                   coalesce(bool_or(u.object_type = simbad_candidate_type(d.path)), false)
                       as same_type
            from shared m
            join unlinked u on u.id = m.object_id
            join {basic} b on b.oid = m.oid
            left join {otypedef} d on d.otype = b.otype
            where u.ra_deg is null or b.ra is null
               or 2 * asind(sqrt(power(sind((b.dec - u.dec_deg) / 2), 2)
                                 + cosd(u.dec_deg) * cosd(b.dec)
                                   * power(sind((b.ra - u.ra_deg) / 2), 2))) * 60
                  <= %(max_sep)s
            group by m.object_id, m.oid
        ),
        best_for_object as (
            select *, rank() over (partition by object_id
                                   order by score desc, same_type desc) as rk,
                      count(*) over (partition by object_id, score, same_type) as tied
            from candidates
        ),
        picked as (
            select object_id, oid, score, method, same_type from best_for_object
            where rk = 1 and tied = 1 and score >= %(min)s
        ),
        best_for_oid as (
            select *, rank() over (partition by oid order by score desc, same_type desc) as rk,
                      count(*) over (partition by oid, score, same_type) as tied
            from picked
        )
        select object_id, oid, score, method from best_for_oid where rk = 1 and tied = 1
    """).format(ident=s["ident"], basic=s["basic"], otypedef=s["otypedef"],
               solar=sql.Literal(SOLAR_SYSTEM_ID)),
        {**params, "factor": SECONDARY_ID_FACTOR, "min": MIN_SIMBAD_LINK,
         "max_sep": MAX_LINK_SEPARATION_ARCMIN, "loose": LOOSE_PLANET_NAME_FACTOR})

    linked = conn.execute("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(simbad)s, l.oid::text, l.object_id, %(release)s, null, l.method, l.score
        from simbad_links l
        where not exists (select 1 from object_catalog_records r
                          where r.catalog_id = %(simbad)s and r.record_key = l.oid::text)
    """, params).rowcount
    pairs = conn.execute(sql.SQL("""
        insert into merge_pairs (loser, survivor)
        select b.id, l.object_id
        from simbad_links l
        join object_catalog_records r on r.catalog_id = %(simbad)s
                                     and r.record_key = l.oid::text
        join astronomical_objects b on b.id = r.object_id
        where b.id <> l.object_id and {b_only}
    """).format(b_only=sql.SQL(SIMBAD_ONLY.format(o="b"))), params).rowcount
    # The merged-in object's record now belongs to the linked object; say how it got there.
    conn.execute("""
        update object_catalog_records r set match_method = l.method,
               confidence = l.score
        from simbad_links l
        where r.catalog_id = %(simbad)s and r.record_key = l.oid::text
          and r.match_method = 'catalog_record'
          and exists (select 1 from merge_pairs p where p.survivor = l.object_id)
    """, params)
    merged = _merge_objects(conn)
    (candidates,) = conn.execute("select count(*) from simbad_links").fetchone()
    return {"objects_linked": linked + merged,
            "simbad_objects_merged_into_linked": merged,
            "link_conflicts": candidates - linked - pairs}


def _simbad_type(s: dict) -> sql.Composed:
    """The canonical type of SIMBAD object `b`, whose main type's definition is `d`.

    Its main type's, mapped by simbad_object_type. A candidate main type maps to nothing,
    so for one the object takes what it's a candidate for (simbad_candidate_type) when one
    of its confirmed types maps to the same: Aldebaran, a candidate long-period variable
    (`LP?`) also typed a star (`*`), is a star. See db/migrations/0020. The subquery runs
    only for candidates, about 2 million objects.
    """
    return sql.SQL("""
        coalesce(simbad_object_type(b.otype, d.path, d.is_candidate),
                 case when d.is_candidate = 1 then (
                     select c.type from (select simbad_candidate_type(d.path) as type) c
                     where exists (
                         select 1 from {otypes} o
                         join {otypedef} od on od.otype = trim(o.otype)
                         where o.oidref = b.oid and od.is_candidate = 0
                           and simbad_object_type(od.otype, od.path, 0) = c.type))
                 end)
    """).format(otypes=s["otypes"], otypedef=s["otypedef"])


def _create_simbad_objects(conn: psycopg.Connection, s: dict, params: dict) -> int:
    """An object for every SIMBAD object that has none, named and placed as SIMBAD has it."""
    return conn.execute(sql.SQL("""
        with missing as (
            select gen_random_uuid() as object_id, b.oid,
                   simbad_display_name(b.main_id) as name,
                   {object_type} as object_type,
                   b.ra, b.dec
            from {basic} b
            left join {otypedef} d on d.otype = b.otype
            where not exists (select 1 from object_catalog_records r
                              where r.catalog_id = %(simbad)s and r.record_key = b.oid::text)
        ),
        new_objects as (
            insert into astronomical_objects
                (id, canonical_name, object_type, object_type_catalog_id, ra_deg, dec_deg,
                 coord_frame, coord_epoch, position_catalog_id, position_release_id)
            select object_id, name, object_type,
                   case when object_type is not null then %(simbad)s end, ra, dec,
                   case when ra is not null then 'ICRS' end,
                   case when ra is not null then 2000.0 end,
                   case when ra is not null then %(simbad)s end,
                   case when ra is not null then %(release)s::bigint end
            from missing
        )
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(simbad)s, oid::text, object_id, %(release)s, null, 'catalog_record', 1
        from missing
    """).format(basic=s["basic"], otypedef=s["otypedef"], object_type=_simbad_type(s)),
        params).rowcount


def _apply_simbad_properties(conn: psycopg.Connection, s: dict, plan: Plan, params: dict
                             ) -> dict[str, int]:
    """Positions (ICRS, epoch J2000) and coarse types from SIMBAD, where no other source
    set them. Objects with several SIMBAD records use the most confident one."""
    conn.execute(sql.SQL("""
        create temp table simbad_current on commit drop as
        select distinct on (r.object_id) r.object_id, b.ra, b.dec,
               {object_type} as object_type
        from object_catalog_records r
        join {basic} b on b.oid = r.record_key::bigint
        left join {otypedef} d on d.otype = b.otype
        where r.catalog_id = %(simbad)s {in_scope}
        order by r.object_id, r.confidence desc, r.record_key
    """).format(basic=s["basic"], otypedef=s["otypedef"], object_type=_simbad_type(s),
                in_scope=_in_scope(plan, "r.object_id")), params)
    positions = conn.execute("""
        update astronomical_objects o
        set ra_deg = c.ra, dec_deg = c.dec, coord_frame = 'ICRS', coord_epoch = 2000.0,
            position_catalog_id = %(simbad)s, position_release_id = %(release)s,
            position_source_row = null, updated_at = now()
        from simbad_current c
        where o.id = c.object_id and c.ra is not null and c.dec is not null
          and (o.position_catalog_id = %(simbad)s
               or (o.position_catalog_id is null and o.ra_deg is null))
          and (o.ra_deg, o.dec_deg, o.position_catalog_id)
              is distinct from (c.ra, c.dec, %(simbad)s)
    """, params).rowcount
    types = conn.execute("""
        update astronomical_objects o
        set object_type = c.object_type,
            object_type_catalog_id = case when c.object_type is not null then %(simbad)s end,
            updated_at = now()
        from simbad_current c
        where o.id = c.object_id
          and (o.object_type_catalog_id = %(simbad)s or o.object_type_catalog_id is null)
          and o.object_type is distinct from c.object_type
    """, params).rowcount
    return {"positions_set": positions, "types_set": types}


# --- 6. JMDC --------------------------------------------------------------------------

def _link_jmdc(conn: psycopg.Connection, inputs: dict, stats: dict) -> None:
    """Link each JMDC star to the one object that carries its name.

    A JMDC record is a star: ID1, the catalog's normalised name for it (preferably HD),
    and every row with that name, one per published measurement. The star links to the
    objects with an identifier that normalizes like ID1 or, when none does, like one of
    its ID2s (the names its publications used). It links only when exactly one object
    matches. Records are links and nothing else depends on them, so each sync rebuilds
    them from the current release: a star that no longer matches loses its link.
    """
    j = inputs[JMDC_ID]
    params = {"jmdc": JMDC_ID, "release": j["release_id"], "min": MIN_SIMBAD_LINK,
              "publication": JMDC_PUBLICATION_NAME_FACTOR, "imprecise": JMDC_IMPRECISE_FACTOR}
    conn.execute(sql.SQL("""
        create temp table jmdc_stars on commit drop as
        select "ID1" as star, min(source_row) as source_row,
               coalesce(bool_or("SINPE" = 1), false) as imprecise,
               array_agg(distinct "ID2") filter (where "ID2" is not null) as publication_names
        from {table} group by "ID1"
    """).format(table=j["table"]))
    conn.execute("""
        create temp table jmdc_names on commit drop as
        select * from (
            select star, 1 as pass, normalize_identifier(star) as key from jmdc_stars
            union
            select star, 2, normalize_identifier(n) from jmdc_stars, unnest(publication_names) n
        ) names
        where key <> ''
    """)
    conn.execute("analyze jmdc_names")
    # About 2,000 names, looked up in each source's identifier index. Through the
    # known_identifiers view the planner joins all ~70 million identifiers instead (minutes,
    # not a second), so the view's two sources are written out here.
    simbad_hits = sql.SQL("")
    if s := inputs.get("simbad"):
        simbad_hits = sql.SQL("""
            union all
            select n.star, n.pass, r.object_id, r.confidence
            from jmdc_names n
            join {ident} i on i.normalized = n.key
            join object_catalog_records r on r.catalog_id = {simbad}
                                         and r.record_key = i.oidref::text
            where r.confidence >= %(min)s
        """).format(ident=s["ident"], simbad=sql.Literal(SIMBAD_ID))
    conn.execute(sql.SQL("""
        create temp table jmdc_candidates on commit drop as
        with hits as (
            select n.star, n.pass, i.object_id, i.confidence
            from jmdc_names n
            join object_identifiers i on i.normalized = n.key
            where i.confidence >= %(min)s
            {simbad_hits}
        ),
        objects as (
            select h.star, h.pass, coalesce(o.merged_into, o.id) as object_id,
                   max(h.confidence) as confidence
            from hits h
            join astronomical_objects o on o.id = h.object_id
            group by 1, 2, 3
        ),
        ranked as (
            select x.*, min(x.pass) over (partition by x.star) as best_pass from objects x
        )
        select star, pass, object_id, confidence from ranked where pass = best_pass
    """).format(simbad_hits=simbad_hits), params)
    conn.execute("""
        create temp table jmdc_links on commit drop as
        select c.star, c.object_id, s.source_row,
               case when c.pass = 1 then 'catalog_name' else 'publication_name' end as method,
               c.confidence * case when c.pass = 1 then 1 else %(publication)s end
                            * case when s.imprecise then %(imprecise)s else 1 end as confidence
        from jmdc_candidates c
        join jmdc_stars s on s.star = c.star
        where (select count(*) from jmdc_candidates x where x.star = c.star) = 1
    """, params)
    removed = conn.execute("""
        delete from object_catalog_records r
        where r.catalog_id = %(jmdc)s
          and not exists (select 1 from jmdc_links l
                          where l.star = r.record_key and l.object_id = r.object_id)
    """, params).rowcount
    linked = conn.execute("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(jmdc)s, star, object_id, %(release)s, source_row, method, confidence
        from jmdc_links
    """ + UPDATE_CHANGED_LINKS, params).rowcount
    (stars,) = conn.execute("select count(*) from jmdc_stars").fetchone()
    unmatched = [r[0] for r in conn.execute("""
        select star from jmdc_stars s
        where not exists (select 1 from jmdc_candidates c where c.star = s.star)
        order by star limit 50""")]
    ambiguous = [r[0] for r in conn.execute("""
        select star from jmdc_candidates group by star having count(*) > 1
        order by star limit 50""")]
    stats["jmdc"] = {"stars": stars, "links_written": linked,
                     "links_removed": removed, "unmatched": unmatched, "ambiguous": ambiguous}
    log.info("jmdc: %s", stats["jmdc"])


# --- 7. JSDC --------------------------------------------------------------------------

def _name_changed(conn: psycopg.Connection, plan: Plan, namespace: str | None = None) -> bool:
    """Whether a star catalog has to be linked again: always, unless the sync is scoped and no
    identifier (of the namespace, if given) changed."""
    if not plan.scoped:
        return True
    (changed,) = conn.execute(
        "select exists (select 1 from changed_ids where %(ns)s::text is null or namespace = %(ns)s)",
        {"ns": namespace}).fetchone()
    return changed


def _link_jsdc(conn: psycopg.Connection, inputs: dict, plan: Plan, stats: dict) -> None:
    """Link each JSDC star to the one object that carries its name, where the catalog puts it.

    A record is a star, keyed by Name: SIMBAD's main identifier for the brightest stars
    ('* alf Ori'), else an HD, TYC, BD or other designation, as SIMBAD wrote them when the
    catalog was made. It links to the objects with an identifier, ours or SIMBAD's, that
    normalizes like the name and that lie within MAX_LINK_SEPARATION_ARCMIN of the
    catalog's J2000 position (or have no position), and only when exactly one does. The
    position guards against a name SIMBAD has since given to another object. As with JMDC,
    the links are rebuilt from the current release on each sync, but for a scoped one, which
    rebuilds those of the stars whose name is an identifier that changed.
    """
    if not _name_changed(conn, plan):
        return
    j = inputs[JSDC_ID]
    params = {"jsdc": JSDC_ID, "release": j["release_id"], "min": MIN_SIMBAD_LINK,
              "max_sep": MAX_LINK_SEPARATION_ARCMIN}
    conn.execute(sql.SQL("""
        create temp table jsdc_stars on commit drop as
        select "Name" as star, source_row, normalize_identifier("Name") as key,
               15 * ("RAh" + "RAm" / 60.0 + "RAs" / 3600.0) as ra,
               case when "DE-" = '-' then -1 else 1 end
                 * ("DEd" + "DEm" / 60.0 + "DEs" / 3600.0) as dec
        from {table}
        where {only}
    """).format(table=j["table"], only=sql.SQL(
        """normalize_identifier("Name") in (select normalized from changed_ids)"""
        if plan.scoped else "true")))
    conn.execute("delete from jsdc_stars where key = ''")
    conn.execute("create index on jsdc_stars (star)")
    conn.execute("analyze jsdc_stars")
    # As for JMDC, each source's identifier index is probed directly: through the
    # known_identifiers view the planner joins every identifier.
    simbad_hits = sql.SQL("")
    if s := inputs.get("simbad"):
        simbad_hits = sql.SQL("""
            union all
            select n.star, r.object_id, r.confidence
            from jsdc_stars n
            join {ident} i on i.normalized = n.key
            join object_catalog_records r on r.catalog_id = {simbad}
                                         and r.record_key = i.oidref::text
            where r.confidence >= %(min)s
        """).format(ident=s["ident"], simbad=sql.Literal(SIMBAD_ID))
    conn.execute(sql.SQL("""
        create temp table jsdc_named on commit drop as
        with hits as (
            select n.star, i.object_id, i.confidence
            from jsdc_stars n
            join object_identifiers i on i.normalized = n.key
            where i.confidence >= %(min)s
            {simbad_hits}
        )
        select h.star, coalesce(o.merged_into, o.id) as object_id,
               max(h.confidence) as confidence
        from hits h
        join astronomical_objects o on o.id = h.object_id
        group by 1, 2
    """).format(simbad_hits=simbad_hits), params)
    conn.execute("""
        create temp table jsdc_candidates on commit drop as
        select c.* from jsdc_named c
        join jsdc_stars s on s.star = c.star
        join astronomical_objects o on o.id = c.object_id
        where o.ra_deg is null
           or 2 * asind(sqrt(power(sind((o.dec_deg - s.dec) / 2), 2)
                             + cosd(s.dec) * cosd(o.dec_deg)
                               * power(sind((o.ra_deg - s.ra) / 2), 2))) * 60
              <= %(max_sep)s
    """, params)
    conn.execute("""
        create temp table jsdc_links on commit drop as
        select c.star, c.object_id, s.source_row, c.confidence
        from (select *, count(*) over (partition by star) as objects from jsdc_candidates) c
        join jsdc_stars s on s.star = c.star
        where c.objects = 1
    """)
    conn.execute("analyze jsdc_links")
    removed = conn.execute(sql.SQL("""
        delete from object_catalog_records r
        where r.catalog_id = %(jsdc)s
          and not exists (select 1 from jsdc_links l
                          where l.star = r.record_key and l.object_id = r.object_id)
          {among}
    """).format(among=sql.SQL("and r.record_key in (select star from jsdc_stars)"
                              if plan.scoped else "")), params).rowcount
    linked = conn.execute("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(jsdc)s, star, object_id, %(release)s, source_row, 'catalog_name', confidence
        from jsdc_links
    """ + UPDATE_CHANGED_LINKS, params).rowcount
    (stars,) = conn.execute("select count(*) from jsdc_stars").fetchone()
    (unmatched,) = conn.execute("""
        select count(*) from jsdc_stars s
        where not exists (select 1 from jsdc_named c where c.star = s.star)""").fetchone()
    (too_far,) = conn.execute("""
        select count(distinct star) from jsdc_named c
        where not exists (select 1 from jsdc_candidates x where x.star = c.star)""").fetchone()
    ambiguous = [r[0] for r in conn.execute("""
        select star from jsdc_candidates group by star having count(*) > 1
        order by star limit 50""")]
    stats["jsdc"] = {"stars": stars, "links_written": linked,
                     "links_removed": removed, "unmatched": unmatched,
                     "named_but_too_far": too_far, "ambiguous": ambiguous}
    log.info("jsdc: %s", stats["jsdc"])


# --- 8. Literature compilation --------------------------------------------------------

def _name_links(conn: psycopg.Connection, inputs: dict, prefix: str, names: sql.Composable,
                source_id: str) -> None:
    """Find the object each name stands for, as JMDC's stars are found: the objects with an
    identifier, ours or SIMBAD's, that normalizes like the name, counted only when exactly
    one does. `names` is a query giving (name, source_row). Identifiers the source asserts
    itself don't count, so a source's own names never link it.

    Creates the temp tables <prefix>_names (name, source_row, key), <prefix>_candidates
    (name, object_id, confidence) and <prefix>_links (name, object_id, source_row,
    confidence), dropped at commit.
    """
    t = {k: sql.Identifier(f"{prefix}_{k}") for k in ("names", "candidates", "links")}
    conn.execute(sql.SQL("""
        create temp table {names} on commit drop as
        select name, min(source_row) as source_row, normalize_identifier(name) as key
        from ({query}) n (name, source_row)
        group by name
    """).format(names=t["names"], query=names))
    simbad_hits = sql.SQL("")
    if s := inputs.get("simbad"):
        simbad_hits = sql.SQL("""
            union all
            select n.name, r.object_id, r.confidence
            from {names} n
            join {ident} i on i.normalized = n.key
            join object_catalog_records r on r.catalog_id = {simbad}
                                         and r.record_key = i.oidref::text
            where r.confidence >= %(min)s
        """).format(names=t["names"], ident=s["ident"], simbad=sql.Literal(SIMBAD_ID))
    conn.execute(sql.SQL("""
        create temp table {candidates} on commit drop as
        with hits as (
            select n.name, i.object_id, i.confidence
            from {names} n
            join object_identifiers i on i.normalized = n.key
            where i.confidence >= %(min)s and i.source_catalog_id <> %(source)s
            {simbad_hits}
        )
        select h.name, coalesce(o.merged_into, o.id) as object_id,
               max(h.confidence) as confidence
        from hits h
        join astronomical_objects o on o.id = h.object_id
        group by 1, 2
    """).format(candidates=t["candidates"], names=t["names"], simbad_hits=simbad_hits),
        {"min": MIN_SIMBAD_LINK, "source": source_id})
    conn.execute(sql.SQL("""
        create temp table {links} on commit drop as
        select c.name, c.object_id, n.source_row, c.confidence
        from (select *, count(*) over (partition by name) as objects
              from {candidates}) c
        join {names} n on n.name = c.name
        where c.objects = 1
    """).format(links=t["links"], candidates=t["candidates"], names=t["names"]))


def _unlinked_names(conn: psycopg.Connection, prefix: str) -> tuple[int, list[str], list[str]]:
    """How many names _name_links read, and those that link to no object or to several."""
    t = {k: sql.Identifier(f"{prefix}_{k}") for k in ("names", "candidates")}
    (count,) = conn.execute(sql.SQL("select count(*) from {}").format(t["names"])).fetchone()
    unmatched = [r[0] for r in conn.execute(sql.SQL("""
        select name from {names} n
        where not exists (select 1 from {candidates} c where c.name = n.name)
        order by name""").format(**t))]
    ambiguous = [r[0] for r in conn.execute(sql.SQL("""
        select name from {candidates} group by name having count(*) > 1
        order by name""").format(**t))]
    return count, unmatched, ambiguous


def _link_literature(conn: psycopg.Connection, inputs: dict, stats: dict) -> None:
    """Link each star of the literature compilation to its object.

    A record is a star, keyed by `star`: the SIMBAD identifier the compilation names it by,
    with every entry that has it. It links as a JMDC star does, to the objects with an
    identifier, ours or SIMBAD's, that normalizes like the name, and only when exactly one
    does (_name_links). Links are rebuilt from the current release on each sync. Every star
    in the file is meant to be found, so one that links to nothing is logged as a warning:
    its name is probably misspelled. The stars' names are in the curated names
    (_link_names); any the compilation gave before is removed here.
    """
    lit = inputs[LITERATURE_ID]
    params = {"lit": LITERATURE_ID, "release": lit["release_id"]}
    _name_links(conn, inputs, "literature",
                sql.SQL("select star, source_row from {}").format(lit["entries"]), LITERATURE_ID)
    removed = conn.execute("""
        delete from object_catalog_records r
        where r.catalog_id = %(lit)s
          and not exists (select 1 from literature_links l
                          where l.name = r.record_key and l.object_id = r.object_id)
    """, params).rowcount
    linked = conn.execute("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(lit)s, name, object_id, %(release)s, source_row, 'catalog_name', confidence
        from literature_links
    """ + UPDATE_CHANGED_LINKS, params).rowcount
    stars, unmatched, ambiguous = _unlinked_names(conn, "literature")
    stats["literature"] = {"stars": stars, "links_written": linked,
                           "links_removed": removed, "unmatched": unmatched,
                           "ambiguous": ambiguous,
                           **_apply_identifiers(conn, [LITERATURE_ID])}
    if unmatched or ambiguous:
        log.warning("literature: stars that link to no single object, probably misnamed: %s",
                    unmatched + ambiguous)
    log.info("literature: %s", stats["literature"])


# --- 9. Hipparcos ---------------------------------------------------------------------

def _link_hipparcos(conn: psycopg.Connection, inputs: dict, plan: Plan, stats: dict) -> None:
    """Link each Hipparcos star to the one object that carries its HIP number.

    A record is a star, keyed by its HIP number. It links to the objects that have
    'HIP <number>' among their identifiers, ours or SIMBAD's, and only when exactly one
    does. As with JMDC, the links are rebuilt from the current release on each sync, unless
    it's a scoped one and no HIP number changed.
    """
    if not _name_changed(conn, plan, "hip"):
        return
    h = inputs[HIPPARCOS_ID]
    params = {"hip": HIPPARCOS_ID, "release": h["release_id"], "min": MIN_SIMBAD_LINK}
    conn.execute(sql.SQL("""
        create temp table hip_stars on commit drop as
        select "HIP"::text as star, source_row,
               normalize_identifier('HIP ' || "HIP") as key
        from {table}
    """).format(table=h["table"]))
    conn.execute("analyze hip_stars")
    # As for JMDC, each source's identifier index is probed directly: through the
    # known_identifiers view the planner joins every identifier.
    simbad_hits = sql.SQL("")
    if s := inputs.get("simbad"):
        simbad_hits = sql.SQL("""
            union all
            select n.star, r.object_id, r.confidence
            from hip_stars n
            join {ident} i on i.normalized = n.key and i.namespace = 'hip'
            join object_catalog_records r on r.catalog_id = {simbad}
                                         and r.record_key = i.oidref::text
            where r.confidence >= %(min)s
        """).format(ident=s["ident"], simbad=sql.Literal(SIMBAD_ID))
    conn.execute(sql.SQL("""
        create temp table hip_candidates on commit drop as
        with hits as (
            select n.star, i.object_id, i.confidence
            from hip_stars n
            join object_identifiers i on i.normalized = n.key and i.namespace = 'hip'
            where i.confidence >= %(min)s
            {simbad_hits}
        )
        select h.star, coalesce(o.merged_into, o.id) as object_id,
               max(h.confidence) as confidence
        from hits h
        join astronomical_objects o on o.id = h.object_id
        group by 1, 2
    """).format(simbad_hits=simbad_hits), params)
    conn.execute("""
        create temp table hip_links on commit drop as
        select c.star, c.object_id, s.source_row, c.confidence
        from (select *, count(*) over (partition by star) as objects from hip_candidates) c
        join hip_stars s on s.star = c.star
        where c.objects = 1
    """)
    conn.execute("analyze hip_links")
    removed = conn.execute("""
        delete from object_catalog_records r
        where r.catalog_id = %(hip)s
          and not exists (select 1 from hip_links l
                          where l.star = r.record_key and l.object_id = r.object_id)
    """, params).rowcount
    linked = conn.execute("""
        insert into object_catalog_records
            (catalog_id, record_key, object_id, release_id, source_row, match_method, confidence)
        select %(hip)s, star, object_id, %(release)s, source_row, 'hip_number', confidence
        from hip_links
    """ + UPDATE_CHANGED_LINKS, params).rowcount
    (stars,) = conn.execute("select count(*) from hip_stars").fetchone()
    (unmatched,) = conn.execute("""
        select count(*) from hip_stars s
        where not exists (select 1 from hip_candidates c where c.star = s.star)""").fetchone()
    ambiguous = [r[0] for r in conn.execute("""
        select star from hip_candidates group by star having count(*) > 1
        order by star::int limit 50""")]
    stats["hipparcos"] = {"stars": stars, "links_written": linked,
                          "links_removed": removed, "unmatched": unmatched,
                          "ambiguous": ambiguous}
    log.info("hipparcos: %s", stats["hipparcos"])


# --- 10. Curated names ----------------------------------------------------------------

def _clear_curated_types(conn: psycopg.Connection, plan: Plan) -> None:
    """Forget the types the curated names set, before SIMBAD's are applied, so an object whose
    entry no longer gives one gets SIMBAD's back. _link_names sets the current ones again.
    An entry's object has its names, so it's in a scoped sync's scope."""
    conn.execute(sql.SQL("""
        update astronomical_objects set object_type = null, object_type_catalog_id = null
        where object_type_catalog_id = {names} {in_scope}
    """).format(names=sql.Literal(NAMES_ID), in_scope=_in_scope(plan, "id")))


def _link_names(conn: psycopg.Connection, inputs: dict, stats: dict) -> None:
    """Give each object of the curated names its display name and aliases.

    An entry's object is found by its `name` as a literature star's is (_name_links). Its
    display name becomes an identifier in DISPLAY_NAMESPACE, which canonical naming puts
    first, and each alias one in ALIAS_NAMESPACE. Both resolve. The catalog keeps no records:
    its names are its only rows, rebuilt from the current release on each sync.

    Every entry is meant to be found, so one that links to no single object is logged as a
    warning. So is an alias the object already has from another source (it does nothing).
    A name another object has is noted in the stats: resolution puts the object a name is
    curated for first (db/migrations/0029), so it takes the name, as the file's comment
    should say. An entry's `object_type` replaces the object's type.
    """
    names = inputs[NAMES_ID]
    params = {"names": NAMES_ID, "release": names["release_id"], "min": MIN_SIMBAD_LINK,
              "alias": ALIAS_NAMESPACE, "display": DISPLAY_NAMESPACE}
    _name_links(conn, inputs, "curated",
                sql.SQL("select object, source_row from {}").format(names["entries"]), NAMES_ID)
    conn.execute(sql.SQL("""
        insert into desired_ids (object_id, namespace, identifier, confidence, method,
                                 source_catalog_id, source_release_id, source_row)
        select l.object_id, case when e.display then %(display)s else %(alias)s end, e.name,
               1.0, case when e.display then 'curated_display_name' else 'curated_alias' end,
               %(names)s, %(release)s, e.source_row
        from {entries} e
        join curated_links l on l.name = e.object
    """).format(entries=names["entries"]), params)
    typed = conn.execute(sql.SQL("""
        update astronomical_objects o
        set object_type = t.object_type, object_type_catalog_id = %(names)s, updated_at = now()
        from (select distinct l.object_id, e.object_type
              from {entries} e
              join curated_links l on l.name = e.object
              where e.object_type is not null) t
        where o.id = t.object_id
    """).format(entries=names["entries"]), params).rowcount
    objects, unmatched, ambiguous = _unlinked_names(conn, "curated")

    # Each name against the identifiers other sources give: the linked object's own (an
    # alias there is redundant), and other objects' (the name is shared).
    conn.execute(sql.SQL("""
        create temp table curated_named on commit drop as
        select e.name, e.display, l.object_id, normalize_identifier(e.name) as key
        from {entries} e
        join curated_links l on l.name = e.object
    """).format(entries=names["entries"]))
    simbad_owners = sql.SQL("")
    if s := inputs.get("simbad"):
        simbad_owners = sql.SQL("""
            union all
            select n.key, r.object_id
            from curated_named n
            join {ident} i on i.normalized = n.key
            join object_catalog_records r on r.catalog_id = {simbad}
                                         and r.record_key = i.oidref::text
            where r.confidence >= %(min)s
        """).format(ident=s["ident"], simbad=sql.Literal(SIMBAD_ID))
    conn.execute(sql.SQL("""
        create temp table curated_owners on commit drop as
        select distinct h.key, coalesce(o.merged_into, o.id) as object_id
        from (select n.key, i.object_id
              from curated_named n
              join object_identifiers i on i.normalized = n.key
              where i.confidence >= %(min)s and i.source_catalog_id <> %(names)s
              {simbad_owners}) h
        join astronomical_objects o on o.id = h.object_id
    """).format(simbad_owners=simbad_owners), params)
    redundant = [r[0] for r in conn.execute("""
        select n.name from curated_named n
        where not n.display
          and exists (select 1 from curated_owners w
                      where w.key = n.key and w.object_id = n.object_id)
        order by n.name""")]
    shared = conn.execute("""
        select n.name, string_agg(distinct o.canonical_name, '; ')
        from curated_named n
        join curated_owners w on w.key = n.key and w.object_id <> n.object_id
        join astronomical_objects o on o.id = w.object_id
        group by n.name
        order by n.name""").fetchall()
    stats["names"] = {"objects": objects, "unmatched": unmatched, "ambiguous": ambiguous,
                      "redundant_aliases": redundant,
                      "shared": dict(shared), "types_set": typed,
                      **_apply_identifiers(conn, [NAMES_ID])}
    if unmatched or ambiguous:
        log.warning("names: entries that link to no single object, probably misnamed: %s",
                    unmatched + ambiguous)
    if redundant:
        log.warning("names: aliases that already resolve to their object, to remove: %s",
                    redundant)
    log.info("names: %s", stats["names"])


# --- 11. Canonical names --------------------------------------------------------------

def _set_canonical_names(conn: psycopg.Connection, inputs: dict, plan: Plan,
                         stats: dict) -> None:
    """Name every object by its best name (CANONICAL_NAME_ORDER): in a scoped sync, every
    object with an identifier of ours, the only ones whose best name can have changed.

    Two kinds of name are told apart here. Another source's name ('name') that SIMBAD
    lists as one of the object's designations, such as the Exoplanet Archive's host names
    'alf Tau' and 'HD 62509', is a 'name_designation'. Against one, a SIMBAD proper name
    without digits, for anything but a planet, is a 'simbad_traditional_name' ('Aldebaran',
    'Pollux') and wins. Names with digits ('Bergfors-6', 'TrES-1 Parent Star') aren't
    traditional names, and planets keep their designations ('51 Peg b', not 'Dimidium').
    Objects without such a designation keep SIMBAD's names in SIMBAD's order: digits
    there don't make a name worse ('M 87*' is better than 'Vir A').

    A planet's SIMBAD main identifier filed as a proper name counts as one only without
    digits ('Proxima Centauri b', over the archive's 'Proxima Cen b'). SIMBAD files some
    planet designations that way too ('NAME CD-59 7727Ab', 'NAME G 139-21b'), which beat
    the archive's own names ('WASP-145 A b', 'GJ 1214 b'): about 200 planets.

    SIMBAD's designations in SIMBAD_NAME_DESIGNATIONS compete only for objects our own
    catalogs give names or designations to. There they beat our designations: CNS5's
    'GJ 406' would otherwise name Wolf 359, whose SIMBAD main identifier is a designation
    and so came last. Ross 154's main identifier is 'CD-23 14742', so any of the object's
    identifiers counts, not only the main one. Objects only SIMBAD knows keep SIMBAD's main
    identifier, a curated alias or not (an alias doesn't rename: with "Epsilon Lyrae" counted
    as a name of ours, eps02 Lyr would be '5 Lyr'): there, SIMBAD's editors chose it over the object's other designations. A
    designation written as another SIMBAD object's is written doesn't count: GJ 9332 A is
    SIMBAD's '* Y Vel', and the Mira 'V* Y Vel' is another star. Case still tells names
    apart here, as normalizing doesn't: 'eps Ind B' is the brown dwarf, 'eps Ind b' a planet.
    """
    _extend_scope(conn)
    in_scope = _in_scope(plan, "r.object_id")
    own_candidates = sql.SQL("""
        select object_id, namespace, identifier, confidence from object_identifiers
        where confidence >= 0.9
    """)
    simbad_candidates = sql.SQL("")
    if s := inputs.get("simbad"):
        own_candidates = sql.SQL("""
            select i.object_id,
                   case when i.namespace = 'name' and exists (
                            select 1 from object_catalog_records r
                            join {ident} d on d.oidref = r.record_key::bigint
                            where r.object_id = i.object_id and r.catalog_id = {simbad}
                              and d.normalized = i.normalized and d.namespace <> 'name')
                        then 'name_designation' else i.namespace end,
                   i.identifier, i.confidence
            from object_identifiers i
            where i.confidence >= 0.9
        """).format(ident=s["ident"], simbad=sql.Literal(SIMBAD_ID))
        # SIMBAD's proper names ('NAME Proxima Centauri') compete with other names; its
        # main identifier is the fallback for objects with nothing else.
        simbad_candidates = sql.SQL("""
            union all
            select r.object_id,
                   case when simbad_display_name(i.id) !~ '[0-9]'
                             and o.object_type is distinct from 'planet'
                             and exists (select 1 from own_names d
                                         where d.object_id = r.object_id
                                           and d.namespace = 'name_designation')
                        then 'simbad_traditional_name' else 'simbad_name' end,
                   simbad_display_name(i.id), r.confidence
            from object_catalog_records r
            join {ident} i on i.oidref = r.record_key::bigint and i.namespace = 'name'
            join astronomical_objects o on o.id = r.object_id
            where r.catalog_id = {simbad} and r.confidence >= 0.9 {in_scope}
            union all
            select r.object_id,
                   case when simbad_namespace(b.main_id) <> 'name' then 'simbad_main'
                        when simbad_display_name(b.main_id) ~ '[0-9]' and exists (
                                 select 1 from astronomical_objects o
                                 where o.id = r.object_id and o.object_type = 'planet')
                            then 'simbad_main'
                        else 'simbad_main_name' end,
                   simbad_display_name(b.main_id), r.confidence
            from object_catalog_records r
            join {basic} b on b.oid = r.record_key::bigint
            where r.catalog_id = {simbad} and r.confidence >= 0.9 {in_scope}
            union all
            select r.object_id,
                   'simbad:' || case when i.namespace = 'variable_star'
                                          and simbad_display_name(i.id) ~ '^V[0-9]'
                                     then 'variable_star_number' else i.namespace end,
                   simbad_display_name(i.id), r.confidence
            from (select distinct object_id from own_names where namespace <> %(alias)s) d
            join object_catalog_records r on r.object_id = d.object_id
                                         and r.catalog_id = {simbad}
            join {ident} i on i.oidref = r.record_key::bigint
                          and i.namespace = any(%(designations)s)
            where r.confidence >= 0.9
              and not exists (select 1 from {ident} j
                              where j.normalized = i.normalized and j.oidref <> i.oidref
                                and simbad_display_name(j.id) = simbad_display_name(i.id))
        """).format(ident=s["ident"], basic=s["basic"], simbad=sql.Literal(SIMBAD_ID),
                    in_scope=in_scope)
    # The other sources' names (some 40,000) first, so SIMBAD's can be weighed against them.
    conn.execute(sql.SQL("""
        create temp table own_names (object_id, namespace, identifier, confidence)
        on commit drop as {own}
    """).format(own=own_candidates))
    conn.execute("analyze own_names")
    # The best names go into a table of their own, with statistics, before the update.
    # Inline, the planner expects a couple of hundred rows instead of ~22 million and looks
    # each object up by index: fine on a local disk, hours on network storage.
    conn.execute(sql.SQL("""
        create temp table best_names on commit drop as
        select distinct on (object_id) object_id, identifier
        from (select * from own_names {simbad}) candidates
        order by object_id, array_position(%(order)s::text[], namespace),
                 confidence desc, length(identifier), identifier
    """).format(simbad=simbad_candidates), {"order": CANONICAL_NAME_ORDER,
                                            "designations": SIMBAD_NAME_DESIGNATIONS,
                                            "alias": ALIAS_NAMESPACE})
    conn.execute("analyze best_names")
    renamed = conn.execute("""
        update astronomical_objects o
        set canonical_name = b.identifier, updated_at = now()
        from best_names b
        where o.id = b.object_id and o.canonical_name is distinct from b.identifier
    """).rowcount
    stats["canonical_names_changed"] = renamed


def _totals(conn: psycopg.Connection) -> dict[str, Any]:
    with conn.cursor(row_factory=dict_row) as cur:
        objects = {r["object_type"] or "unclassified": r["n"] for r in cur.execute(
            "select object_type, count(*) as n from astronomical_objects"
            " where merged_into is null group by 1")}
        merged = cur.execute("select count(*) as n from astronomical_objects"
                             " where merged_into is not null").fetchone()["n"]
        if merged:
            objects["merged_into_another"] = merged
        records = {r["catalog_id"]: r["n"] for r in cur.execute(
            "select catalog_id, count(*) as n from object_catalog_records group by 1")}
        identifiers = {r["namespace"]: r["n"] for r in cur.execute(
            "select namespace, count(*) as n from object_identifiers group by 1")}
        relations = cur.execute("select count(*) as n from object_relations").fetchone()["n"]
    return {"objects": objects, "catalog_records": records, "identifiers": identifiers,
            "relations": relations}
