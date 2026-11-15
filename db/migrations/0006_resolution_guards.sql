-- Two fixes to resolve_identifier.
--
-- 1. A query whose lookup key is empty matches nothing. Normalization drops punctuation
--    and SIMBAD's class markers, so '%', '*', '-', 'V*' and 'Cl*' all normalize to '',
--    and SIMBAD has one identifier whose key is also '' ('NAME CMa*'). Without this guard
--    those queries resolved to that object with full confidence.
-- 2. When one object is hit through several identifiers of equal confidence, the one
--    reported as matched is chosen deterministically (by identifier), not arbitrarily.
--
-- Otherwise the function is unchanged from 0005.

create or replace function resolve_identifier(query text)
returns table (
    object_id          uuid,
    canonical_name     text,
    object_type        text,
    matched_identifier text,
    namespace          text,
    confidence         real,
    method             text,
    source_catalog_id  text,
    name_match         smallint
)
language sql stable parallel safe as $fn$
    with q as (
        select normalize_identifier(query) as key,
               lower(regexp_replace(query, '\s+', '', 'g')) as written
    ),
    hits as (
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
    candidates as (
        select distinct on (o.id)
               o.id, o.canonical_name, o.object_type, h.identifier, h.namespace,
               h.confidence, h.method, h.source_catalog_id
        from hits h
        join astronomical_objects m on m.id = h.object_id
        join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
        order by o.id, h.confidence desc, h.source_catalog_id, h.identifier, h.namespace
    ),
    own_names as (
        select c.id, c.canonical_name as name from candidates c
        union all
        select c.id, simbad_display_name(b.main_id)
        from candidates c
        join object_catalog_records r on r.object_id = c.id and r.catalog_id = 'simbad'
        -- The case keeps the cast away from other catalogs' keys ('host:...').
        join simbad.basic b on b.oid = case when r.catalog_id = 'simbad'
                                            then r.record_key::bigint end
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
               ), 0)::smallint as name_match
        from candidates c, q
    )
    select id, canonical_name, object_type, identifier, namespace, confidence, method,
           source_catalog_id, name_match
    from ranked
    order by confidence desc, name_match desc, canonical_name
$fn$;
