-- Resolution ranks candidates that tie on confidence by how directly the query names them.
--
-- Normalization makes different designations collide. 'M 31' is the Andromeda Galaxy's
-- main identifier in SIMBAD, but 'NAME M31*' (its nucleus as a radio source) has the same
-- lookup key, and so does 'SV* M 31' (a variable star in Serpens: the class marker is
-- dropped). All three came back at confidence 1, so a lookup of 'M 31' was ambiguous.
--
-- name_match says how the query relates to the object's own names, its canonical name
-- and the main identifier of each SIMBAD record it has:
--   2  the query is one of them as written, ignoring case and spaces ('m31' for 'M 31')
--   1  the query is another spelling of one (same lookup key: 'alpha Cen A' for 'alf Cen A')
--   0  the query matches only another of the object's identifiers
-- So 'M31' is the galaxy ('M 31') rather than its nucleus ('M31*'), which shares the key.
-- Candidates are ordered by confidence, then name_match. Two candidates that tie on both
-- are genuinely ambiguous; the caller decides what to do with that.


-- SQL function bodies are checked when created, so simbad.basic must exist. Loading a
-- SIMBAD release replaces this placeholder with the real view.
do $$
begin
    if to_regclass('simbad.basic') is null then
        create view simbad.basic as
            select null::bigint as catalog_release_id, null::bigint as oid,
                   null::text as main_id
            where false;
    end if;
end
$$;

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
        union all
        select r.object_id, simbad_display_name(s.id), s.namespace, r.confidence,
               'simbad_identifier', 'simbad'
        from q
        join simbad.ident s on s.normalized = q.key
        join object_catalog_records r on r.catalog_id = 'simbad'
                                     and r.record_key = s.oidref::text
    ),
    candidates as (
        select distinct on (o.id)
               o.id, o.canonical_name, o.object_type, h.identifier, h.namespace,
               h.confidence, h.method, h.source_catalog_id
        from hits h
        join astronomical_objects m on m.id = h.object_id
        join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
        order by o.id, h.confidence desc, h.source_catalog_id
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
