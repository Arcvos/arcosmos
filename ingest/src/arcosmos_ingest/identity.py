"""Identity sync: canonical objects, their catalog records, identifiers and relations.

Runs as one transaction over the active releases and is safe to repeat:
  1. CNS5, as used by the active nearby-stars build: one object per CNS5 entry, with its
     CNS5, GJ, HIP and Gaia DR3 identifiers, plus Gaia IDs the build matched by position.
  2. NASA Exoplanet Archive hosts: attached to an existing object by a shared Gaia DR3
     source id, or else by HIP number or designation when exactly one object is the best
     candidate. Otherwise a host gets a new object.
  3. Planets: one object each, orbiting its host's object, named as the archive names it
     and as each established host designation plus the planet letter ('GJ 551 b').
  4. GCNS records are linked to objects that share their Gaia source id.
  5. Canonical names are recomputed from the best identifier each object has.

Objects are never deleted or re-keyed. A record maps to the same object in every
release, and a source that stops asserting an identifier has it removed.
"""

from __future__ import annotations

import logging
from typing import Any

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from . import releases
from .config import Config, ingest_version
from .db import connect, require_migrated
from .pgload import table_suffix
from .releases import IngestError
from .sources.cds_catalogs import CNS5, GCNS
from .sources.nasa_exoplanet_archive import JOB as NEA
from .sources.nearby_stars import JOB as NEARBY

log = logging.getLogger(__name__)

JOB_NAME = "identity_sync"
NEA_ID = NEA.catalog.id
# Lowest score at which an archive host joins an existing object by HIP or designation.
MIN_HOST_MATCH = 0.65
# A shared HIP number or designation is a slightly weaker link than a shared Gaia source.
SECONDARY_ID_FACTOR = 0.95
# Planet names built from a host designation and the planet letter.
DERIVED_PLANET_NAME_CONFIDENCE = 0.9
# Preference for canonical names, best first. Among equals: confidence, then shortest.
CANONICAL_NAME_ORDER = ["name", "gj", "hd", "hip", "cns5", "gaia_dr3", "tic", "gaia_dr2"]


def sync(cfg: Config) -> dict[str, Any]:
    with connect(cfg.database_url) as conn:
        require_migrated(conn, cfg.migrations_dir)
        releases.lock_catalog(conn, "identity")
        run_id = releases.start_job_run(conn, JOB_NAME, ingest_version(), {})
        try:
            with conn.transaction():
                inputs = _inputs(conn)
                _create_work_tables(conn)
                stats: dict[str, Any] = {}
                _sync_cns5(conn, inputs, stats)
                _sync_nea(conn, inputs, stats)
                _link_gcns(conn, inputs, stats)
                _set_canonical_names(conn, stats)
                stats["totals"] = _totals(conn)
            releases.finish_run(conn, run_id, "succeeded", details={
                "inputs": {k: v["release_id"] for k, v in inputs.items()}, **stats})
            return stats
        except BaseException as exc:
            try:
                releases.finish_run(conn, run_id, "failed", error=f"{type(exc).__name__}: {exc}")
            except Exception:
                log.exception("could not record the failed run")
            raise


def _inputs(conn: psycopg.Connection) -> dict[str, dict[str, Any]]:
    nearby = releases.active_release(conn, NEARBY.catalog.id)
    nea = releases.active_release(conn, NEA_ID)
    if not nearby or not nea:
        raise IngestError("Identity sync needs active nearby-stars and nasa-exoplanet-archive "
                          "releases. Run `pnpm ingest nea` and `pnpm ingest nearby-stars` first.")
    built_from = nearby["metadata"]["inputs"]

    def physical(schema: str, table: str, release_identifier: str) -> sql.Identifier:
        return sql.Identifier(schema, f"{table}_{table_suffix(release_identifier)}")

    return {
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


def _create_work_tables(conn: psycopg.Connection) -> None:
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
            insert into astronomical_objects (id, canonical_name, object_type)
            select object_id, name, object_type from missing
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
        delete from object_identifiers i
        where i.source_catalog_id = any(%(sources)s)
          and not exists (
              select 1 from desired_ids d
              where d.object_id = i.object_id and d.namespace = i.namespace
                and d.normalized = i.normalized and d.source_catalog_id = i.source_catalog_id)
    """, {"sources": sources}).rowcount
    written = conn.execute("""
        insert into object_identifiers
            (object_id, namespace, identifier, confidence, method,
             source_catalog_id, source_release_id, source_row)
        select distinct on (object_id, namespace, normalized, source_catalog_id)
               object_id, namespace, identifier, confidence, method,
               source_catalog_id, source_release_id, source_row
        from desired_ids
        where source_catalog_id = any(%(sources)s)
        order by object_id, namespace, normalized, source_catalog_id, confidence desc, identifier
        on conflict (object_id, namespace, normalized, source_catalog_id) do update set
            identifier = excluded.identifier, confidence = excluded.confidence,
            method = excluded.method, source_release_id = excluded.source_release_id,
            source_row = excluded.source_row, updated_at = now()
        where (object_identifiers.identifier, object_identifiers.confidence,
               object_identifiers.method, object_identifiers.source_release_id,
               object_identifiers.source_row)
              is distinct from (excluded.identifier, excluded.confidence, excluded.method,
                                excluded.source_release_id, excluded.source_row)
    """, {"sources": sources}).rowcount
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
    # and names only match other catalogs, so two archive hosts never merge on them.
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
            join object_identifiers i on i.normalized = normalize_identifier(k.ident)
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
        join (
            select object_id, namespace, identifier, confidence from object_identifiers
            where source_catalog_id <> %(nea)s
            union all
            select object_id, namespace, identifier, confidence from desired_ids
            where source_catalog_id = %(nea)s
        ) host_id on host_id.object_id = hr.object_id
        where p.pl_letter is not null
          and host_id.namespace in ('name', 'gj', 'hd', 'hip')
          and host_id.confidence >= 0.9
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
        on conflict (catalog_id, record_key) do update set
            object_id = excluded.object_id, release_id = excluded.release_id,
            source_row = excluded.source_row, match_method = excluded.match_method,
            confidence = excluded.confidence, last_seen_at = now()
    """).format(gcns=inputs["gcns"]["table"]), {"release": inputs["gcns"]["release_id"]}).rowcount
    stats["gcns"] = {"records_linked_or_refreshed": linked}
    log.info("gcns: %s", stats["gcns"])


# --- 5. Canonical names ---------------------------------------------------------------

def _set_canonical_names(conn: psycopg.Connection, stats: dict) -> None:
    renamed = conn.execute("""
        update astronomical_objects o
        set canonical_name = best.identifier, updated_at = now()
        from (
            select distinct on (object_id) object_id, identifier
            from object_identifiers
            where confidence >= 0.9
            order by object_id, array_position(%(order)s::text[], namespace),
                     confidence desc, length(identifier), identifier
        ) best
        where o.id = best.object_id and o.canonical_name is distinct from best.identifier
    """, {"order": CANONICAL_NAME_ORDER}).rowcount
    stats["canonical_names_changed"] = renamed


def _totals(conn: psycopg.Connection) -> dict[str, Any]:
    with conn.cursor(row_factory=dict_row) as cur:
        objects = {r["object_type"] or "unclassified": r["n"] for r in cur.execute(
            "select object_type, count(*) as n from astronomical_objects group by 1")}
        records = {r["catalog_id"]: r["n"] for r in cur.execute(
            "select catalog_id, count(*) as n from object_catalog_records group by 1")}
        identifiers = {r["namespace"]: r["n"] for r in cur.execute(
            "select namespace, count(*) as n from object_identifiers group by 1")}
        relations = cur.execute("select count(*) as n from object_relations").fetchone()["n"]
    return {"objects": objects, "catalog_records": records, "identifiers": identifiers,
            "relations": relations}
