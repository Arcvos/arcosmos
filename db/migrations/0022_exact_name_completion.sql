-- Completion offers the name typed in full first: "Saturn" offers the planet Saturn before
-- the Saturn Nebula, "Mars" Mars before Marsic.
--
-- complete_names() (0019) orders each rank by citations, the publications SIMBAD lists for
-- the object. The Sun's planets (the Solar System compilation) have no SIMBAD record, so no
-- citations, and a name only starting with the query came first: the Saturn Nebula (1,025)
-- for "Saturn", Jupiter's Ghost Nebula (843) for "Jupiter". Now, within a rank, a name whose
-- letters and digits are exactly the query's (`plain`, spaces aside) comes before the rest,
-- and among an object's names that one is the name shown. Otherwise the function is
-- unchanged from 0019.

-- Load pg_trgm, so the function's pg_trgm.similarity_threshold is a setting it defines.
-- Unloaded, it's a placeholder, and setting one takes privileges the migrating role may not
-- have ("permission denied to set parameter"). 0019 ran after 0018 had loaded it.
select similarity('', '');

create or replace function complete_names(query text, max_results integer default 8)
returns table (
    object_id          uuid,
    canonical_name     text,
    object_type        text,
    name               text,
    kind               smallint,
    score              real,
    citations          integer,
    source_catalog_id  text
)
language sql stable parallel safe
set pg_trgm.similarity_threshold = 0.3
as $fn$
    with q as (
        select normalize_identifier(query) as norm, loose_key(query) as loose,
               plain_name(query) as plain, replace(plain_name(query), ' ', '') as compact
    ),
    hits as (
        select n.object_id, n.identifier, n.source_catalog_id, n.citations,
               case when starts_with(replace(n.plain, ' ', ''), q.compact) then 1
                    when strpos(' ' || n.plain, ' ' || q.plain) > 0 then 2
                    when starts_with(n.loose, q.loose) then 3
                    when strpos(' ' || n.norm, ' ' || q.norm) > 0 then 4
                    else 5 end::smallint as rank,
               replace(n.plain, ' ', '') = q.compact as exact,
               similarity(n.loose, q.loose) as score
        from q
        join name_lookup n
          on starts_with(replace(n.plain, ' ', ''), q.compact)
          or strpos(' ' || n.plain, ' ' || q.plain) > 0
          or starts_with(n.loose, q.loose)
          or (q.norm <> '' and strpos(' ' || n.norm, ' ' || q.norm) > 0)
          or (length(q.loose) >= 3 and n.loose % q.loose)
        where length(q.loose) >= 2 and length(q.compact) >= 2
    ),
    per_object as (
        select distinct on (coalesce(o.merged_into, o.id))
               coalesce(o.merged_into, o.id) as id, h.identifier, h.rank, h.exact, h.score,
               h.citations, h.source_catalog_id
        from hits h
        join astronomical_objects o on o.id = h.object_id
        order by coalesce(o.merged_into, o.id), h.rank, h.exact desc, h.score desc,
                 length(h.identifier), h.identifier
    ),
    scored as (
        select p.id, o.canonical_name, o.object_type, p.identifier, p.rank, p.exact,
               (case when p.rank in (1, 3) then 1 when p.rank in (2, 4) then 2 else 3 end)::smallint
                   as kind,
               p.score::real as score, p.citations, p.source_catalog_id
        from per_object p
        join astronomical_objects o on o.id = p.id
    )
    select id, canonical_name, object_type, identifier, kind, score, citations, source_catalog_id
    from scored
    where rank < 5 or not exists (select 1 from scored s where s.rank < 5)
    order by rank, exact desc, case when rank = 5 then score end desc nulls last,
             citations desc nulls last, length(identifier), identifier
    limit max_results
$fn$;
