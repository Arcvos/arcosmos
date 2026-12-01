-- Names that are close enough, and ties broken by how much an object is studied.
--
-- 1. A loose match. "Stephenson 218", "Stephenson 2 18" and "Westerlund 126" name the stars
--    Stephenson 2-18 and Westerlund 1-26, but their normalized keys differ ('stephenson 218'
--    against 'stephenson 2 - 18'). loose_key() drops everything but letters and digits from
--    the normalized key, and name_lookup holds the loose key of every name-like identifier:
--    SIMBAD's proper names ('NAME ...', about 11,600) and the names, aliases and display names
--    of our own sources. Designations are left out: there the loose key collides ('BD+12 345'
--    and 'BD+1 2345' are both 'bd12345'), and they number 73 million. Identity sync rebuilds
--    the table (refresh_name_lookup), as it rebuilds the nearby-star links.
--
--    resolve_identifier looks there only when nothing matches the normalized key, and flags
--    the candidates `loose`.
--
-- 2. Citations. Each candidate carries the number of publications SIMBAD lists for it
--    (basic.nbref; null for an object without a SIMBAD record), and ties are ordered by it.
--    The API decides whether a tie is broken: only when the first is cited at least 10 times
--    as often as the next (objects.ts), so "M 87" is the galaxy, not a star in it, while
--    "Fomalhaut b" (the star TW PsA, or the planet) stays ambiguous.
--
-- Otherwise resolve_identifier is unchanged from 0016. Its result gains columns, so it is
-- dropped and created again.

create function loose_key(text) returns text
language sql immutable parallel safe as $$
    select regexp_replace(normalize_identifier($1), '[^[:alnum:]]+', '', 'g')
$$;

create table name_lookup (
    loose              text not null,
    object_id          uuid not null,
    identifier         text not null,
    namespace          text not null,
    confidence         real not null,
    source_catalog_id  text not null
);
create index name_lookup_loose on name_lookup (loose);

comment on table name_lookup is
    'Name-like identifiers by loose key (loose_key), for resolve_identifier''s loose match. '
    'Rebuilt by refresh_name_lookup() at each identity sync.';

create function refresh_name_lookup() returns bigint
language plpgsql as $fn$
declare
    n bigint;
begin
    truncate name_lookup;
    insert into name_lookup (loose, object_id, identifier, namespace, confidence, source_catalog_id)
    select loose_key(i.identifier), i.object_id, i.identifier, i.namespace, i.confidence,
           i.source_catalog_id
    from object_identifiers i
    where i.namespace in ('name', 'display_name', 'popular_name') and i.confidence >= 0.9;
    if to_regclass('simbad.ident') is not null then
        insert into name_lookup (loose, object_id, identifier, namespace, confidence, source_catalog_id)
        select loose_key(s.id), r.object_id, simbad_display_name(s.id), s.namespace, r.confidence,
               'simbad'
        from simbad.ident s
        join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = s.oidref::text
        where s.namespace = 'name' and r.confidence >= 0.9;
    end if;
    delete from name_lookup where loose = '';
    analyze name_lookup;
    select count(*) into n from name_lookup;
    return n;
end
$fn$;

select refresh_name_lookup();

drop function resolve_identifier(text);

create function resolve_identifier(query text)
returns table (
    object_id          uuid,
    canonical_name     text,
    object_type        text,
    matched_identifier text,
    namespace          text,
    confidence         real,
    method             text,
    source_catalog_id  text,
    name_match         smallint,
    letter_match       smallint,
    citations          integer,
    loose              boolean
)
language sql stable parallel safe as $fn$
    with q as (
        select normalize_identifier(query) as key,
               loose_key(query) as loose,
               lower(regexp_replace(query, '\s+', '', 'g')) as written,
               -- How the query writes mu or nu, if it does: 'gcvs' in capitals, else 'greek'.
               case when query ~ '(^|[^A-Za-z])(MU|NU)([^A-Za-z]|$)' then 'gcvs'
                    when query ~* '(^|[^A-Za-z])(mu|nu)([^A-Za-z]|$)'
                      or query ~ ('[' || chr(956) || chr(957) || ']') then 'greek'
               end as letters
    ),
    exact as (
        select i.object_id, i.identifier, i.namespace, i.confidence, i.method,
               i.source_catalog_id
        from q
        join object_identifiers i on i.normalized = q.key
        where q.key <> ''
        union all
        select r.object_id, simbad_display_name(s.id), s.namespace, r.confidence,
               'simbad_identifier', 'simbad'
        from q
        join simbad.ident s on s.normalized = q.key
        join object_catalog_records r on r.catalog_id = 'simbad'
                                     and r.record_key = s.oidref::text
        where q.key <> ''
    ),
    -- Only when nothing matches exactly: names whose letters and digits are the query's.
    loose_hits as (
        select n.object_id, n.identifier, n.namespace, n.confidence, 'loose_name' as method,
               n.source_catalog_id
        from q
        join name_lookup n on n.loose = q.loose
        where q.loose <> '' and not exists (select 1 from exact)
    ),
    hits as (
        select *, false as loose from exact
        union all
        select *, true from loose_hits
    ),
    resolved as (
        select coalesce(m.merged_into, m.id) as id, h.*
        from hits h
        join astronomical_objects m on m.id = h.object_id
    ),
    candidates as (
        select distinct on (o.id)
               o.id, o.canonical_name, o.object_type, h.identifier, h.namespace,
               h.confidence, h.method, h.source_catalog_id, h.loose
        from resolved h
        join astronomical_objects o on o.id = h.id
        order by o.id, h.confidence desc, h.source_catalog_id, h.identifier, h.namespace
    ),
    -- Whether an object is named, among the identifiers the query hit, with mu or nu
    -- written as the query writes it.
    letters as (
        select h.id,
               bool_or(h.identifier ~ '(^|[^A-Za-z])(MU|NU)([^A-Za-z]|$)') as gcvs,
               bool_or(h.identifier ~ '(^|[^A-Za-z])([mM]u|[nN]u)([^A-Za-z]|$)'
                       or h.identifier ~ ('[' || chr(956) || chr(957) || ']')) as greek
        from resolved h
        group by h.id
    ),
    simbad_records as (
        select c.id, b.main_id, b.nbref
        from candidates c
        join object_catalog_records r on r.object_id = c.id and r.catalog_id = 'simbad'
        -- The case keeps the cast away from other catalogs' keys ('host:...').
        join simbad.basic b on b.oid = case when r.catalog_id = 'simbad'
                                            then r.record_key::bigint end
    ),
    own_names as (
        select c.id, c.canonical_name as name from candidates c
        union all
        select s.id, simbad_display_name(s.main_id) from simbad_records s
    ),
    ranked as (
        select c.*,
               coalesce((
                   select max(case
                       when lower(regexp_replace(n.name, '\s+', '', 'g')) = q.written
                           then 2
                       when normalize_identifier(n.name) = q.key then 1
                       else 0 end)
                   from own_names n where n.id = c.id
               ), 0)::smallint as name_match,
               (case q.letters when 'gcvs' then coalesce(l.gcvs, false)
                               when 'greek' then coalesce(l.greek, false)
                               else false end)::int::smallint as letter_match,
               (select max(s.nbref) from simbad_records s where s.id = c.id)::integer as citations
        from candidates c
        cross join q
        left join letters l on l.id = c.id
    )
    select id, canonical_name, object_type, identifier, namespace, confidence, method,
           source_catalog_id, name_match, letter_match, citations, loose
    from ranked
    order by confidence desc, letter_match desc, name_match desc, citations desc nulls last,
             canonical_name
$fn$;
