-- Which Arcosmos objects each nearby-stars row stands for, computed once per identity sync.
--
-- The 3D search API needs this three ways: to name the stars it returns, to count each
-- star's planets (and filter on them), and to find the row for a target object. Working
-- it out per request meant a SIMBAD identifier lookup per star, and the three paths could
-- disagree. Precomputed, all three read the same links with index lookups.
--
-- A row links to an object by, in order of preference (rank):
--   1  its CNS5 entry's catalog record (identity sync links every CNS5 entry)
--   2  a GCNS catalog record with the row's Gaia DR3 source id
--   3  the Gaia DR3 id among the object's identifiers (from the archive and CNS5)
--   4  the Gaia DR3 id among SIMBAD's identifiers for the object
-- A row can link to more than one object (duplicates identity sync hasn't merged); each
-- link keeps its best rank. Objects are stored as they stand after merges.
--
-- It is a table filled by refresh_star_objects(), not a materialized view: publishing a
-- catalog release drops and recreates the catalog's views, which a materialized view on
-- them would block. Rows carry the nearby-stars release they were computed for, so a
-- stale table matches nothing rather than the wrong stars. Identity sync refreshes it.

create schema if not exists nearby;

create table nearby.star_objects (
    catalog_release_id bigint   not null,
    source_catalog_id  text     not null,
    source_row         integer  not null,
    object_id          uuid     not null,
    rank               smallint not null,
    primary key (catalog_release_id, source_catalog_id, source_row, object_id)
);

create index star_objects_object on nearby.star_objects (object_id);

create function refresh_star_objects() returns bigint
language plpgsql as $fn$
declare
    linked bigint;
begin
    truncate nearby.star_objects;
    insert into nearby.star_objects
        (catalog_release_id, source_catalog_id, source_row, object_id, rank)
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
           coalesce(m.merged_into, m.id), min(l.rank)
    from links l
    join astronomical_objects m on m.id = l.object_id
    group by 1, 2, 3, 4;
    get diagnostics linked = row_count;
    analyze nearby.star_objects;
    return linked;
end
$fn$;

-- Fill it now if the tables it reads exist (identity sync refreshes it from then on).
do $$
begin
    if to_regclass('nearby.stars') is not null and to_regclass('simbad.ident') is not null then
        perform refresh_star_objects();
    end if;
end
$$;
