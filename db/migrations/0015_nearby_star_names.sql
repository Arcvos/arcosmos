-- Each nearby star's name, kept with its link to its object (0007).
--
-- GET /stars/all names every star in the table at once, for the neighborhood map's labels.
-- Looking 270,000 names up in astronomical_objects per request meant as many random index
-- probes into a table of some 22 million rows: 4.5 s with a warm cache, far more cold. So
-- refresh_star_objects() copies each linked object's canonical name beside the link. Identity
-- sync names objects (_set_canonical_names) before it refreshes the links, so the copy is
-- always the current name.

alter table nearby.star_objects add column canonical_name text;

create or replace function refresh_star_objects() returns bigint
language plpgsql as $fn$
declare
    linked bigint;
begin
    truncate nearby.star_objects;
    insert into nearby.star_objects
        (catalog_release_id, source_catalog_id, source_row, object_id, rank, canonical_name)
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
           o.id, min(l.rank), o.canonical_name
    from links l
    join astronomical_objects m on m.id = l.object_id
    join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
    group by 1, 2, 3, 4, 6;
    get diagnostics linked = row_count;
    analyze nearby.star_objects;
    return linked;
end
$fn$;

-- The links already there get their names now; identity sync keeps them from then on.
update nearby.star_objects so
set canonical_name = o.canonical_name
from astronomical_objects o
where o.id = so.object_id;
