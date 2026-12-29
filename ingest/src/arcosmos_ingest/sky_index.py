"""The cone-search fallback: HEALPix pixels for positions SIMBAD's own index misses.

The API's cone search finds objects by NESTED HEALPix pixel at order 10. SIMBAD publishes
that pixel for its objects (simbad.basic.hpx), and the API reads it directly. Two kinds of
position have no SIMBAD pixel, and this module computes theirs into sky_index_fallback
(db/migrations/0008):

  - SIMBAD objects with a position but an empty hpx: about 18,400, all older SIMBAD
    records. Live SIMBAD has the same gap; nothing in their positions explains it.
  - Objects with a position but no SIMBAD record at all: about 300.

Each pixel is computed from the position stored beside it, with cdshealpix, which gives
exactly SIMBAD's pixel for SIMBAD's positions. Identity sync calls refresh() after it
settles which object every record belongs to; `pnpm ingest sky-index` runs it alone.
"""

from __future__ import annotations

import logging

import numpy as np
import psycopg
from astropy import units as u
from cdshealpix import nested

log = logging.getLogger(__name__)

# The order of SIMBAD's basic.hpx.
ORDER = 10


def pixels(ra_deg: list[float], dec_deg: list[float]) -> list[int]:
    """NESTED HEALPix pixels at ORDER for ICRS positions in degrees."""
    if not ra_deg:
        return []
    ra = np.asarray(ra_deg, dtype=np.float64) % 360.0
    dec = np.asarray(dec_deg, dtype=np.float64)
    return [int(p) for p in nested.lonlat_to_healpix(ra * u.deg, dec * u.deg, ORDER)]


def refresh(conn: psycopg.Connection) -> dict[str, int]:
    """Rebuild sky_index_fallback from the current SIMBAD release and objects."""
    with conn.transaction():
        # The partial index on basic (hpx is null and ra is not null) finds these quickly.
        simbad_rows = conn.execute("""
            select coalesce(m.merged_into, m.id), b.oid, b.ra, b.dec, b.catalog_release_id
            from simbad.basic b
            join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = b.oid::text
            join astronomical_objects m on m.id = r.object_id
            where b.hpx is null and b.ra is not null and b.dec is not null
        """).fetchall()
        own_rows = conn.execute("""
            select o.id, o.ra_deg, o.dec_deg, o.position_catalog_id, o.position_release_id
            from astronomical_objects o
            where o.merged_into is null and o.ra_deg is not null and o.dec_deg is not null
              and o.position_catalog_id is not null
              and not exists (select 1 from object_catalog_records r
                              where r.object_id = o.id and r.catalog_id = 'simbad')
        """).fetchall()

        simbad_pix = pixels([r[2] for r in simbad_rows], [r[3] for r in simbad_rows])
        own_pix = pixels([r[1] for r in own_rows], [r[2] for r in own_rows])

        # Filled apart, so the table is locked only while it's swapped, not for the upload.
        conn.execute("create temp table new_sky_index (like sky_index_fallback) on commit drop")
        with conn.cursor().copy(
            "copy new_sky_index (object_id, simbad_oid, ra_deg, dec_deg, hpx, "
            "position_catalog_id, position_release_id) from stdin"
        ) as copy:
            for (object_id, oid, ra, dec, release_id), hpx in zip(simbad_rows, simbad_pix):
                copy.write_row((object_id, oid, ra, dec, hpx, "simbad", release_id))
            for (object_id, ra, dec, catalog_id, release_id), hpx in zip(own_rows, own_pix):
                copy.write_row((object_id, None, ra, dec, hpx, catalog_id, release_id))
        conn.execute("truncate sky_index_fallback")
        conn.execute("insert into sky_index_fallback select * from new_sky_index")
        conn.execute("drop table new_sky_index")
    conn.execute("analyze sky_index_fallback")
    stats = {"simbad_without_hpx": len(simbad_rows), "objects_without_simbad": len(own_rows)}
    log.info("sky index fallback: %s", stats)
    return stats
