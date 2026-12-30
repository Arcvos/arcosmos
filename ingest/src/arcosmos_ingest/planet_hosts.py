"""Gaia DR4's parallax of every planet host, from the tiles on R2 into planet_host_dr4.

GET /exoplanets sorts and filters by each host's distance, for thousands of hosts in one
request, where GET /objects gives one star's and reads its Gaia DR4 parallax from R2. This
copies that parallax for the hosts' Gaia DR3 sources (db/migrations/0033), so the two agree.

The DR4 source of a DR3 one is found as the API finds it (dr4Of in api/src/v1/gaia-sources.ts):

  1. DR4's source of the same number, where ESA's dr3_source_id says it is this one;
  2. else the source our DR3-to-DR4 links name, where its dr3_source_id says so;
  3. else DR4's source of the same number, where neither has another counterpart. That may be
     another star, so DR3's position is kept beside it, and the API decides.

Only sources without a row from the current builds are read, so a run with nothing new costs
one query. Identity sync's command runs it, since a new host's identifiers come from there.
"""

from __future__ import annotations

import logging
from typing import Any

import psycopg

from . import releases
from .config import Config, ingest_version
from .db import connect
from .gaia_dr4 import CORE_ROOT
from .releases import IngestError
from .sources.gaia_dr4_candidates import (DR3_ROOT, HOST_BUILD, HOST_DR3_BUILD, HOST_DR3_COLUMNS,
                                          HOST_LINKS_BUILD, Builds)

log = logging.getLogger(__name__)

JOB_NAME = "planet_hosts"
BUILDS = f"dr4/{HOST_BUILD} links/{HOST_LINKS_BUILD} dr3/{HOST_DR3_BUILD}"
DR4_COLUMNS = ["parallax", "parallax_error", "astrometry_origin", "unreliable_astrometry", "ra",
               "dec", "phot_g_mean_mag"]
COLUMNS = ["dr3_source_id", "dr4_source_id", "found_by", *DR4_COLUMNS,
           *(f"dr3_{c}" for c in HOST_DR3_COLUMNS), "builds"]


def wanted(conn: psycopg.Connection) -> set[int]:
    """The Gaia DR3 sources of the planets' hosts that have no row from the current builds.

    The identifiers are those the API reads a host's sources from (dr3SourcesOf in
    api/src/v1/distances.ts): ours, and its SIMBAD record's."""
    rows = conn.execute(
        """
        with hosts as (
            select distinct object_id from object_catalog_records
            where catalog_id = 'nasa-exoplanet-archive' and record_key like 'host:%%'
        ), named as (
            select i.identifier from hosts h
            join object_identifiers i on i.object_id = h.object_id and i.namespace = 'gaia_dr3'
            union
            select s.id from hosts h
            join object_catalog_records r on r.object_id = h.object_id and r.catalog_id = 'simbad'
            -- The case keeps the cast away from other catalogs' keys ('host:...').
            join simbad.ident s on s.namespace = 'gaia_dr3'
             and s.oidref = case when r.catalog_id = 'simbad' then r.record_key::bigint end
        ), sources as (
            select distinct substring(identifier from '([0-9]+)\\s*$')::bigint as id from named
        )
        select id from sources
        where id is not null
          and not exists (select from planet_host_dr4 d where d.dr3_source_id = id and d.builds = %s)
        """, (BUILDS,)).fetchall()
    return {source for (source,) in rows}


def _by_id(table: Any) -> dict[int, dict[str, Any]]:
    return {r["source_id"]: r for r in table.to_pylist()} if table is not None else {}


def match(ids: set[int], same: dict[int, dict[str, Any]], links: dict[int, int],
          renumbered: dict[int, dict[str, Any]],
          dr3: dict[int, dict[str, Any]]) -> list[tuple[Any, ...]]:
    """A row for each DR3 source: `same` holds DR4's rows of the same numbers, `links` the DR4
    source each renumbered one became, `renumbered` those sources' rows, and `dr3` DR3's rows."""
    rows = []
    for source in sorted(ids):
        row, found_by, old = None, None, None
        own = same.get(source)
        if own and own["dr3_source_id"] == source:
            row, found_by = own, "dr3_neighbourhood"
        elif source in links:
            # A source the links renumber isn't DR4's source of its old number, whatever that is.
            linked = renumbered.get(links[source])
            if linked and linked["dr3_source_id"] == source:
                row, found_by = linked, "dr3_neighbourhood"
        elif own and own["dr3_source_id"] is None and source in dr3:
            row, found_by, old = own, "same_source_id", dr3[source]
        rows.append((source, row and row["source_id"], found_by,
                     *(row and row[c] for c in DR4_COLUMNS),
                     *(old and old[c] for c in HOST_DR3_COLUMNS), BUILDS))
    return rows


def read(cfg: Config, ids: set[int]) -> list[tuple[Any, ...]]:
    with Builds(cfg) as builds:
        dr4 = builds.tiles_of(f"{CORE_ROOT}/{HOST_BUILD}",
                              ["source_id", "dr3_source_id", *DR4_COLUMNS])
        same = _by_id(builds.find(dr4, ids, "source_id")[0])
        rest = {i for i in ids if i not in same or same[i]["dr3_source_id"] != i}
        links = builds.renumbered(rest)
        renumbered = _by_id(builds.find(dr4, set(links.values()), "dr3_neighbourhood")[0])
        unlinked = {i for i in rest - set(links) if i in same and same[i]["dr3_source_id"] is None}
        dr3 = {}
        if unlinked:
            tiles = builds.tiles_of(f"{DR3_ROOT}/{HOST_DR3_BUILD}", ["source_id", *HOST_DR3_COLUMNS])
            dr3 = _by_id(builds.find(tiles, unlinked, "same_number_dr3")[0])
    return match(ids, same, links, renumbered, dr3)


def refresh(cfg: Config) -> dict[str, int]:
    """Reads the parallaxes of the hosts' sources that have none yet, if there are any."""
    with connect(cfg.database_url, work_mem=cfg.work_mem) as conn:
        releases.lock_catalog(conn, JOB_NAME)
        ids = wanted(conn)
        if not ids:
            log.info("planet hosts: every Gaia DR4 parallax is here already")
            return {"read": 0}
        if cfg.r2 is None:
            raise IngestError(f"{len(ids)} planet hosts' Gaia DR4 parallaxes are to be read from "
                              "the builds on R2: set the R2 variables, then run "
                              "`pnpm ingest planet-hosts`. Until then a search may place them "
                              "elsewhere than their own pages do.")
        run_id = releases.start_job_run(conn, JOB_NAME, ingest_version(), {"builds": BUILDS})
        try:
            rows = read(cfg, ids)
            stats = {
                "read": len(rows),
                "dr3_neighbourhood": sum(r[2] == "dr3_neighbourhood" for r in rows),
                "same_source_id": sum(r[2] == "same_source_id" for r in rows),
                "without_dr4": sum(r[1] is None for r in rows),
            }
            with releases.publishing(conn, run_id):
                # A build that changed: its sources' old rows give way.
                conn.execute("delete from planet_host_dr4 where dr3_source_id = any(%s)",
                             (sorted(ids),))
                with conn.cursor().copy(
                        f"copy planet_host_dr4 ({', '.join(COLUMNS)}) from stdin") as copy:
                    for row in rows:
                        copy.write_row(row)
            releases.finish_run(conn, run_id, "succeeded", details=dict(stats))
        except BaseException as exc:
            releases.finish_run(conn, run_id, "failed", error=str(exc) or type(exc).__name__)
            raise
    log.info("planet hosts: %s", stats)
    return stats
