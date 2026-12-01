-- Suggestions for a name nothing matches: "Betelguese" suggests Betelgeuse.
--
-- A misspelled name resolves to nothing, even loosely (0017). suggest_names() offers the
-- objects whose names look most like it, by trigram similarity (pg_trgm) of loose keys,
-- among the same name-like identifiers as the loose match (name_lookup: SIMBAD's proper
-- names, our names, aliases and display names). It suggests and never resolves: the API
-- returns them with its 404, and a client offers them as "Did you mean ...?".
--
-- Tried on 24 misspellings of well-known names (2026-12-01), the intended object came first
-- for every one, at similarities from 0.33 ("Rigle" for Rigel) to 0.75; unrelated names
-- crowd in below about 0.30 ("Sirrah" for "Sirus"). So the threshold is pg_trgm's default,
-- 0.3, set on the function so a session's setting can't change it. Each object appears once,
-- by its most similar name; ties go to the object SIMBAD cites more. Queries under three
-- letters and digits get none: they make too few trigrams to compare.

create extension if not exists pg_trgm;

create index name_lookup_trigrams on name_lookup using gin (loose gin_trgm_ops);

create function suggest_names(query text, max_suggestions integer default 5)
returns table (
    object_id       uuid,
    canonical_name  text,
    object_type     text,
    name            text,
    score           real,
    citations       integer
)
language sql stable parallel safe
set pg_trgm.similarity_threshold = 0.3
as $fn$
    with q as (
        select loose_key(query) as loose
    ),
    hits as (
        select distinct on (coalesce(o.merged_into, o.id))
               coalesce(o.merged_into, o.id) as id, n.identifier,
               similarity(n.loose, q.loose) as score
        from q
        join name_lookup n on n.loose % q.loose
        join astronomical_objects o on o.id = n.object_id
        where length(q.loose) >= 3
        order by coalesce(o.merged_into, o.id), similarity(n.loose, q.loose) desc, n.identifier
    ),
    scored as (
        select h.id, o.canonical_name, o.object_type, h.identifier, h.score::real as score,
               (select max(b.nbref)
                from object_catalog_records r
                -- The case keeps the cast away from other catalogs' keys ('host:...').
                join simbad.basic b on b.oid = case when r.catalog_id = 'simbad'
                                                    then r.record_key::bigint end
                where r.object_id = h.id and r.catalog_id = 'simbad')::integer as citations
        from hits h
        join astronomical_objects o on o.id = h.id
    )
    select id, canonical_name, object_type, identifier, score, citations
    from scored
    order by score desc, citations desc nulls last, canonical_name
    limit max_suggestions
$fn$;
