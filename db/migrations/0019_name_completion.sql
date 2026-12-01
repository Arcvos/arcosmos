-- Completion as a name is typed: "Betel" offers Betelgeuse, "Centauri" Proxima Centauri.
--
-- complete_names() searches the names the loose match and the suggestions use (name_lookup,
-- 0017: SIMBAD's proper names, our names, aliases and display names), for a search box to
-- offer while someone types. Each object appears once, by its best name. Ranked:
--
--   1. a name that starts with the query as typed, spaces and punctuation aside ('betel');
--   2. a name with a word that starts with it as typed ('centauri' in Proxima Centauri);
--   3. and 4. the same with both normalized, as resolution compares them: Greek letters and
--      constellation names abbreviated ('alpha Cen' finds 'alf Cen ...'). As typed comes
--      first because normalizing abbreviates what a person is typing out: "Proxima Cent"
--      is 'proxima cent', which no normalized name ('proxima cen') starts with, and
--      "Centauri" becomes 'cen', which every 'Cen ...' name starts with;
--   5. a name that looks like it (trigram similarity of 0.3 or more, as suggest_names in
--      0018), for a typo made while typing; only from three letters and digits, and only
--      when nothing ranks higher: beside Betelgeuse for "Betel", "BEL" and "bet Pic" are
--      noise, while "Betelgu" finds Betelgeuse only this way.
--
-- 1 and 3 are reported as kind 1 (a prefix), 2 and 4 as kind 2 (a word), 5 as kind 3.
-- Within a rank, the most studied object comes first (the publications SIMBAD lists,
-- basic.nbref), so "Pro" offers Procyon and Proxima Centauri before obscure names; rank 5
-- by similarity. name_lookup gains each name's normalized form (norm) and its plain form
-- (plain: lowercase, runs of anything but letters and digits made one space),
-- and its object's citations, read when the table is rebuilt: looked up per match, a
-- one-letter query took 230 ms. A query needs two letters or digits: one matches thousands
-- of names, each joined to its object (still 220 ms), and a search box waits for a second
-- anyway. From two, a query takes 8 to 20 ms.

-- A name as typed, for comparing with what is being typed: lowercase, words apart.
create function plain_name(text) returns text
language sql immutable parallel safe as $$
    select btrim(regexp_replace(lower($1), '[^[:alnum:]]+', ' ', 'g'))
$$;

alter table name_lookup add column norm text, add column plain text, add column citations integer;
update name_lookup set norm = normalize_identifier(identifier), plain = plain_name(identifier);
alter table name_lookup alter column norm set not null, alter column plain set not null;

-- The publications SIMBAD lists for each name's object (basic.nbref; null without a record).
create function name_lookup_citations() returns void
language sql as $fn$
    update name_lookup n
    set citations = (
        select max(b.nbref)
        from object_catalog_records r
        -- The case keeps the cast away from other catalogs' keys ('host:...').
        join simbad.basic b on b.oid = case when r.catalog_id = 'simbad'
                                            then r.record_key::bigint end
        where r.object_id = n.object_id and r.catalog_id = 'simbad')
$fn$;

select name_lookup_citations();

create or replace function refresh_name_lookup() returns bigint
language plpgsql as $fn$
declare
    n bigint;
begin
    truncate name_lookup;
    insert into name_lookup (loose, norm, plain, object_id, identifier, namespace, confidence,
                             source_catalog_id)
    select loose_key(i.identifier), normalize_identifier(i.identifier), plain_name(i.identifier),
           i.object_id, i.identifier, i.namespace, i.confidence, i.source_catalog_id
    from object_identifiers i
    where i.namespace in ('name', 'display_name', 'popular_name') and i.confidence >= 0.9;
    if to_regclass('simbad.ident') is not null then
        insert into name_lookup (loose, norm, plain, object_id, identifier, namespace,
                                 confidence, source_catalog_id)
        select loose_key(s.id), s.normalized, plain_name(simbad_display_name(s.id)), r.object_id,
               simbad_display_name(s.id), s.namespace, r.confidence, 'simbad'
        from simbad.ident s
        join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = s.oidref::text
        where s.namespace = 'name' and r.confidence >= 0.9;
    end if;
    delete from name_lookup where loose = '';
    if to_regclass('simbad.basic') is not null then
        perform name_lookup_citations();
    end if;
    analyze name_lookup;
    select count(*) into n from name_lookup;
    return n;
end
$fn$;

create function complete_names(query text, max_results integer default 8)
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
               coalesce(o.merged_into, o.id) as id, h.identifier, h.rank, h.score,
               h.citations, h.source_catalog_id
        from hits h
        join astronomical_objects o on o.id = h.object_id
        order by coalesce(o.merged_into, o.id), h.rank, h.score desc, length(h.identifier),
                 h.identifier
    ),
    scored as (
        select p.id, o.canonical_name, o.object_type, p.identifier, p.rank,
               (case when p.rank in (1, 3) then 1 when p.rank in (2, 4) then 2 else 3 end)::smallint
                   as kind,
               p.score::real as score, p.citations, p.source_catalog_id
        from per_object p
        join astronomical_objects o on o.id = p.id
    )
    select id, canonical_name, object_type, identifier, kind, score, citations, source_catalog_id
    from scored
    where rank < 5 or not exists (select 1 from scored s where s.rank < 5)
    order by rank, case when rank = 5 then score end desc nulls last, citations desc nulls last,
             length(identifier), identifier
    limit max_results
$fn$;
