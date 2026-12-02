-- Cross-match: the stars that move too fast for its widened search.
--
-- Cross-match (POST /sky/match) moves each SIMBAD position, published at epoch J2000, by its
-- proper motion to the epoch of the position it is matched against. Around each position it
-- searches SIMBAD's pixels out to the match radius plus 0.5"/yr for every year between the
-- two epochs, which every object moving slower than that stays within (FAST_MOVER_MAS_YR in
-- api/src/v1/match.ts; change both together).
--
-- The rest are kept here, so each position can search them with a reach of their own: the
-- SIMBAD objects moving at least 500 mas/yr. On the 2026-10-14 release that is 5,613 of
-- the 13.6 million with a proper motion, Barnard's star the fastest at 10.4"/yr. Small
-- enough for every position of a batch to be tested against all of them.
--
-- Identity sync rebuilds it, since it follows the SIMBAD release.

create table sky_fast_movers (
    simbad_oid bigint           primary key,
    ra         double precision not null,
    dec        double precision not null,
    -- As SIMBAD publishes them, in mas/yr: pmra is mu_alpha* = mu_alpha cos(dec).
    pmra       double precision not null,
    pmdec      double precision not null,
    -- The total proper motion, in mas/yr.
    pm         double precision not null
);

comment on table sky_fast_movers is
    'SIMBAD objects moving at least 500 mas/yr, for cross-match (POST /sky/match). '
    'Rebuilt by refresh_sky_fast_movers() at each identity sync.';

create function refresh_sky_fast_movers() returns bigint
language plpgsql as $fn$
declare
    n bigint;
begin
    truncate sky_fast_movers;
    insert into sky_fast_movers (simbad_oid, ra, dec, pmra, pmdec, pm)
    select oid, ra, dec, pmra, pmdec, sqrt(pmra ^ 2 + pmdec ^ 2)
    from simbad.basic
    where ra is not null and dec is not null and pmra is not null and pmdec is not null
      and pmra ^ 2 + pmdec ^ 2 >= 500.0 ^ 2;
    get diagnostics n = row_count;
    return n;
end
$fn$;

-- Filled now where SIMBAD is loaded; a database without it gets them at its first sync.
do $$
begin
    if to_regclass('simbad.basic') is not null then
        perform refresh_sky_fast_movers();
    end if;
end
$$;
