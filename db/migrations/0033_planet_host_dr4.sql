-- Gaia DR4's parallax of each planet host, so that a search of the NASA Exoplanet Archive's
-- planets places a host where the host's own page does.
--
-- GET /objects reads DR4's parallax from the tiles on R2, which thousands of hosts in one request
-- can't. So `pnpm ingest planet-hosts` copies it here for every Gaia DR3 source a host is known by
-- (planet_hosts.py), and identity sync runs it after each sync. The API reads it in
-- hostDistances (api/src/v1/distances.ts).
--
-- A row is keyed by the DR3 source, not the object, so it can't go stale: Gaia's builds never
-- change, and which source a host is comes from its identifiers when it is asked for. A DR3
-- source with no DR4 source has a row too, all null, so it isn't looked for again.

create table planet_host_dr4 (
    dr3_source_id           bigint primary key,
    -- The DR4 source it probably is. By `same_source_id` that is only DR4's source of the same
    -- number: the API takes it for the same star only where the two positions agree
    -- (sameSourceByPosition), from the columns below.
    dr4_source_id           bigint,
    found_by                text check (found_by in ('dr3_neighbourhood', 'same_source_id')),
    -- DR4's columns, as ESA names them.
    parallax                double precision,
    parallax_error          real,
    astrometry_origin       text,
    unreliable_astrometry   boolean,
    ra                      double precision,
    dec                     double precision,
    phot_g_mean_mag         real,
    -- DR3's row, for `same_source_id` alone.
    dr3_ra                  double precision,
    dr3_dec                 double precision,
    dr3_pmra                double precision,
    dr3_pmdec               double precision,
    dr3_parallax            double precision,
    dr3_phot_g_mean_mag     real,
    -- The builds on R2 it was read from: 'dr4/v1 links/v1 dr3/v2'.
    builds                  text not null,
    check ((dr4_source_id is null) = (found_by is null))
);
