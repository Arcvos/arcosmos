-- Identity sync's served tables, refreshed without shutting their readers out.
--
-- refresh_star_objects(), refresh_name_lookup() and refresh_sky_fast_movers() truncated their
-- table and filled it again in one transaction. TRUNCATE takes an ACCESS EXCLUSIVE lock, held
-- until the commit, so every nearby-star, name-completion or cross-match request waited while
-- the rows were worked out: a minute locally, longer in production.
--
-- 1. Each now works its rows out in a temporary table, then changes only the rows that differ.
--    Readers see the old rows until the commit and never wait. Indexes stay in place.
-- 2. refresh_name_lookup() can be given the objects to refresh, for a sync that knows which
--    changed (identity.py, "The fast path"). Without them it covers every name.
-- 3. object_catalog_records.last_seen_at is written only when a link changes. Identity sync
--    rewrote some 580,000 unchanged links each time to move it, and nothing reads it.

-- 1. From 0015, but for the way the rows are stored.
create or replace function refresh_star_objects() returns bigint
language plpgsql as $fn$
declare
    linked bigint;
begin
    drop table if exists pg_temp.new_star_objects;
    create temp table new_star_objects on commit drop as
    with links as (
        select n.catalog_release_id, n.source_catalog_id, n.source_row, r.object_id, 1 as rank
        from nearby.stars n
        join object_catalog_records r on r.catalog_id = 'cns5' and r.record_key = n.cns5_id::text
        where n.source_catalog_id = 'cns5'
        union all
        select n.catalog_release_id, n.source_catalog_id, n.source_row, r.object_id, 2
        from nearby.stars n
        join object_catalog_records r on r.catalog_id = 'gcns'
                                     and r.record_key = n.gaia_dr3_source_id::text
        union all
        select n.catalog_release_id, n.source_catalog_id, n.source_row, i.object_id, 3
        from nearby.stars n
        cross join lateral (select normalize_identifier('Gaia DR3 ' || n.gaia_dr3_source_id) as key) k
        join object_identifiers i on i.normalized = k.key and i.namespace = 'gaia_dr3'
        where n.gaia_dr3_source_id is not null
        union all
        -- Lateral, so each row probes SIMBAD's identifier index rather than joining all of it.
        select n.catalog_release_id, n.source_catalog_id, n.source_row, r.object_id, 4
        from nearby.stars n
        cross join lateral (
            select s.oidref from simbad.ident s
            where s.normalized = normalize_identifier('Gaia DR3 ' || n.gaia_dr3_source_id)
        ) s
        join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = s.oidref::text
        where n.gaia_dr3_source_id is not null
    )
    select l.catalog_release_id, l.source_catalog_id, l.source_row,
           o.id as object_id, min(l.rank)::smallint as rank, o.canonical_name
    from links l
    join astronomical_objects m on m.id = l.object_id
    join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
    group by 1, 2, 3, 4, 6;
    get diagnostics linked = row_count;
    analyze new_star_objects;

    delete from nearby.star_objects so
    where not exists (
        select 1 from new_star_objects n
        where n.catalog_release_id = so.catalog_release_id
          and n.source_catalog_id = so.source_catalog_id
          and n.source_row = so.source_row and n.object_id = so.object_id);
    insert into nearby.star_objects as so
        (catalog_release_id, source_catalog_id, source_row, object_id, rank, canonical_name)
    select catalog_release_id, source_catalog_id, source_row, object_id, rank, canonical_name
    from new_star_objects
    on conflict (catalog_release_id, source_catalog_id, source_row, object_id) do update
        set rank = excluded.rank, canonical_name = excluded.canonical_name
        where (so.rank, so.canonical_name) is distinct from (excluded.rank, excluded.canonical_name);
    drop table new_star_objects;
    analyze nearby.star_objects;
    return linked;
end
$fn$;

-- From 0021, but for the way the rows are stored.
create or replace function refresh_sky_fast_movers() returns bigint
language plpgsql as $fn$
declare
    n bigint;
begin
    drop table if exists pg_temp.new_fast_movers;
    create temp table new_fast_movers on commit drop as
    select oid as simbad_oid, ra, dec, pmra, pmdec, sqrt(pmra ^ 2 + pmdec ^ 2) as pm
    from simbad.basic
    where ra is not null and dec is not null and pmra is not null and pmdec is not null
      and pmra ^ 2 + pmdec ^ 2 >= 500.0 ^ 2;
    get diagnostics n = row_count;
    analyze new_fast_movers;

    delete from sky_fast_movers m
    where not exists (select 1 from new_fast_movers w where w.simbad_oid = m.simbad_oid);
    insert into sky_fast_movers as m (simbad_oid, ra, dec, pmra, pmdec, pm)
    select simbad_oid, ra, dec, pmra, pmdec, pm from new_fast_movers
    on conflict (simbad_oid) do update
        set ra = excluded.ra, dec = excluded.dec, pmra = excluded.pmra, pmdec = excluded.pmdec,
            pm = excluded.pm
        where (m.ra, m.dec, m.pmra, m.pmdec, m.pm)
              is distinct from (excluded.ra, excluded.dec, excluded.pmra, excluded.pmdec, excluded.pm);
    drop table new_fast_movers;
    analyze sky_fast_movers;
    return n;
end
$fn$;

-- 2. The rules are 0029's. The indexes 0029 dropped and built around each load stay.
create index if not exists name_lookup_loose on name_lookup (loose);
create index if not exists name_lookup_trigrams on name_lookup using gin (loose gin_trgm_ops)
    where not designation;
create index if not exists name_lookup_written_trigrams
    on name_lookup using gin (compact gin_trgm_ops) where designation;

drop function refresh_name_lookup();
drop function name_lookup_citations();

create function refresh_name_lookup(only_objects uuid[] default null) returns bigint
language plpgsql as $fn$
declare
    n bigint;
begin
    drop table if exists pg_temp.new_names, pg_temp.new_simbad_names;
    create temp table new_names (like name_lookup including defaults including generated)
        on commit drop;
    insert into new_names (loose, norm, plain, written, object_id, identifier, namespace,
                           confidence, source_catalog_id)
    select loose_key(i.identifier), normalize_identifier(i.identifier), plain_name(i.identifier),
           i.identifier, i.object_id, i.identifier, i.namespace, i.confidence, i.source_catalog_id
    from object_identifiers i
    where i.namespace in ('name', 'display_name', 'popular_name') and i.confidence >= 0.9
      and (only_objects is null or i.object_id = any (only_objects));

    if to_regclass('simbad.ident') is not null then
        create temp table new_simbad_names (id text, normalized text, namespace text,
                                            object_id uuid, confidence real) on commit drop;
        if only_objects is null then
            -- A query for each partial index the SIMBAD ingest builds.
            insert into new_simbad_names
            select s.id, s.normalized, s.namespace, r.object_id, r.confidence
            from simbad.ident s
            join object_catalog_records r on r.catalog_id = 'simbad'
                                         and r.record_key = s.oidref::text
            where s.namespace = 'name' and r.confidence >= 0.9
            union all
            select s.id, s.normalized, s.namespace, r.object_id, r.confidence
            from simbad.ident s
            join object_catalog_records r on r.catalog_id = 'simbad'
                                         and r.record_key = s.oidref::text
            where s.namespace = 'name-iau' and r.confidence >= 0.9
            union all
            select s.id, s.normalized, s.namespace, r.object_id, r.confidence
            from simbad.ident s
            join object_catalog_records r on r.catalog_id = 'simbad'
                                         and r.record_key = s.oidref::text
            where s.namespace in ('bayer_flamsteed', 'wolf', 'ross', 'variable_star')
              and r.confidence >= 0.9;
        else
            insert into new_simbad_names
            select s.id, s.normalized, s.namespace, r.object_id, r.confidence
            from object_catalog_records r
            join simbad.ident s on s.oidref = case when r.catalog_id = 'simbad'
                                                   then r.record_key::bigint end
            where r.object_id = any (only_objects) and r.catalog_id = 'simbad'
              and r.confidence >= 0.9
              and s.namespace in ('name', 'name-iau', 'bayer_flamsteed', 'wolf', 'ross',
                                  'variable_star');
        end if;
        insert into new_names (loose, norm, plain, written, object_id, identifier, namespace,
                               confidence, source_catalog_id)
        select loose_key(s.id), s.normalized, plain_name(simbad_display_name(s.id)),
               simbad_display_name(s.id), s.object_id, simbad_display_name(s.id), s.namespace,
               s.confidence, 'simbad'
        from new_simbad_names s
        where s.namespace = 'name'
           -- The IAU's names ('NAME-IAU Malmok'), but where the object has the name already.
           or (s.namespace = 'name-iau'
               and not exists (select 1 from object_identifiers i
                               where i.object_id = s.object_id and i.normalized = s.normalized));
        -- The designations that serve as names (SIMBAD_NAME_DESIGNATIONS), written out.
        insert into new_names (loose, norm, plain, written, designation, object_id, identifier,
                               namespace, confidence, source_catalog_id)
        select loose_key(s.id), s.normalized, plain_name(d.written), d.written, true, s.object_id,
               d.identifier, s.namespace, s.confidence, 'simbad'
        from new_simbad_names s
        cross join lateral (
            select simbad_display_name(s.id) as identifier,
                   written_designation(simbad_display_name(s.id)) as written) d
        where s.namespace in ('bayer_flamsteed', 'wolf', 'ross', 'variable_star');
        drop table new_simbad_names;
    end if;
    delete from new_names where loose = '';
    analyze new_names;
    if to_regclass('simbad.basic') is not null then
        update new_names n
        set citations = (
            select max(b.nbref)
            from object_catalog_records r
            -- The case keeps the cast away from other catalogs' keys ('host:...').
            join simbad.basic b on b.oid = case when r.catalog_id = 'simbad'
                                                then r.record_key::bigint end
            where r.object_id = n.object_id and r.catalog_id = 'simbad');
    end if;
    -- An empty SIMBAD record (no position) under a designation an object with a position has
    -- too, written alike: a second "Alpha Aurigae" beside Capella's. resolve_identifier
    -- prefers the other.
    delete from new_names n
    using astronomical_objects o
    where o.id = n.object_id and n.designation and o.ra_deg is null
      and exists (select 1
                  from new_names other
                  join astronomical_objects p on p.id = other.object_id
                  where other.norm = n.norm and other.written = n.written
                    and other.object_id <> n.object_id and p.ra_deg is not null);
    if only_objects is not null then
        -- The other may be an object that isn't being refreshed.
        delete from new_names n
        using astronomical_objects o
        where o.id = n.object_id and n.designation and o.ra_deg is null
          and exists (select 1
                      from name_lookup other
                      join astronomical_objects p on p.id = other.object_id
                      where other.norm = n.norm and other.written = n.written
                        and other.object_id <> all (only_objects) and p.ra_deg is not null);
    end if;
    -- After the citations, which are read from the records of the object as stored.
    update new_names n set object_id = o.merged_into
    from astronomical_objects o
    where o.id = n.object_id and o.merged_into is not null;

    -- Rows have no key, so they are compared whole. Of rows alike, one is kept. Two deletes,
    -- since "a copy, or not among the new" in one compares every row with every other.
    delete from name_lookup l
    where (only_objects is null or l.object_id = any (only_objects))
      and not exists (select 1 from new_names w where w::text = l::text);
    delete from name_lookup t
    using (select l.ctid as id, row_number() over (partition by l::text) as copy
           from name_lookup l
           where only_objects is null or l.object_id = any (only_objects)) old
    where t.ctid = old.id and old.copy > 1;
    insert into name_lookup (loose, norm, plain, written, designation, object_id, identifier,
                             namespace, confidence, source_catalog_id, citations)
    select distinct loose, norm, plain, written, designation, object_id, identifier,
                    namespace, confidence, source_catalog_id, citations
    from new_names w
    where not exists (select 1 from name_lookup l where l::text = w::text);
    drop table new_names;
    analyze name_lookup;
    select count(*) into n from name_lookup;
    return n;
end
$fn$;

comment on table name_lookup is
    'Name-like identifiers by loose key (loose_key), for resolve_identifier''s loose match and '
    'complete_names. Kept by refresh_name_lookup() at each identity sync.';

-- 3.
comment on column object_catalog_records.last_seen_at is
    'When identity sync last changed the link. A sync that finds it unchanged leaves it alone.';
