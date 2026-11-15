-- Cone search: which objects lie within an angle of a position.
--
-- Positions are found by HEALPix pixel (NESTED, order 10), from two sources:
--
-- 1. SIMBAD's own pixel, simbad.basic.hpx, for every SIMBAD object that has one (about
--    22.05 million). It is indexed here for the active release; the SIMBAD ingest builds
--    the same index for every later release.
-- 2. sky_index_fallback, for positions SIMBAD's index misses: SIMBAD objects with a
--    position but no hpx (about 18,400; SIMBAD leaves the column empty for them, and live
--    SIMBAD agrees), and objects with a position but no SIMBAD record at all (about 300).
--    Their pixels are computed with cdshealpix from the same position, the same way
--    SIMBAD's are (verified identical on a sample of 3,000). Identity sync refreshes it,
--    and `pnpm ingest sky-index` does so on its own.
--
-- Each pixel stays paired with the position it was computed from, so the API filters on
-- exactly the position it indexed.

create table sky_index_fallback (
    object_id           uuid             not null references astronomical_objects (id),
    -- Set when the position is SIMBAD's (the object's SIMBAD record lacks an hpx).
    simbad_oid          bigint,
    ra_deg              double precision not null,
    dec_deg             double precision not null,
    hpx                 bigint           not null,
    position_catalog_id text             not null references catalogs (id),
    position_release_id bigint           references catalog_releases (id)
);

create index sky_index_fallback_hpx on sky_index_fallback (hpx);

-- The indexes the SIMBAD ingest now builds, for release tables loaded before it did.
do $$
declare
    t text;
begin
    for t in select tablename from pg_tables
             where schemaname = 'simbad' and tablename ~ '^basic_r[0-9]+$' loop
        execute format('create index if not exists %I on simbad.%I (hpx)', t || '_hpx_idx', t);
        execute format('create index if not exists %I on simbad.%I (oid) where hpx is null and ra is not null',
                       t || '_hpx_missing', t);
        execute format('analyze simbad.%I', t);
    end loop;
end
$$;
