-- Completion offers the designations that serve as names, written out as people write them:
-- "UY Scu" offers UY Scuti, "Eta Car" Eta Carinae, "61 Cy" 61 Cygni.
--
-- name_lookup (0017) held proper names alone, so completion knew no designation. For the
-- most searched stars known by one (UY Scuti, VY Canis Majoris, Eta Carinae, R Leporis) it
-- offered only names that looked alike, and picking one led elsewhere: "UY Scuti" offered
-- UYSO 1, "VY Canis Majoris" VY CMa A, "Alpha Centauri" alf Cae BC. Checked on 68 popular
-- searches (2026-12-17), 17 offered a wrong object first and 14 nothing.
--
-- 1. The designations identity sync treats as names (SIMBAD_NAME_DESIGNATIONS in
--    identity.py): Bayer and Flamsteed, variable-star (GCVS), Wolf and Ross, about 62,000.
--    Each keeps SIMBAD's identifier ('UY Sct') and gains `written`, the name as people write
--    it in full (written_designation: 'UY Scuti', 'Alpha Centauri A', 'Theta1 Orionis C'),
--    which completion and the suggestions match what is typed against and show. A proper
--    name is written as it is.
--    Each written form normalizes as its identifier does, so it resolves to the same object.
-- 2. Look-alikes, for a typo (completion's last rank, and suggest_names, 0018), compare a
--    designation as written: "Alpha Centuri" against 'alphacentauri', not the loose key
--    'alfcen'. Short loose keys look like too much: by them "Spika" suggested S Pic before
--    Spica, and "Andromda" AN Dra before Andromeda. A designation must also look more alike
--    than a name (designation_similarity_min). Proper names compare by loose key, as
--    before. A suggestion is given as written ("Did you mean Alpha Centauri?").
-- 3. plain_name() folds accents, so "Tau Bootis" completes to Tau Boötis.
-- 4. An index on each SIMBAD release's designations, so rebuilding the table reads 62,000
--    rows instead of scanning all 73 million identifiers. The SIMBAD ingest builds it for
--    new releases.
-- 5. Resolution's loose match leaves the designations out, so what resolves is unchanged.
-- 6. refresh_name_lookup() builds the table's indexes after loading it, and follows merges
--    when it stores each name's object, so completion reads objects only for the names it
--    returns: "Cen", which every star in Centaurus matches, took 57 ms instead of 24.
--    `compact`, the plain name without spaces, is stored.
--
-- The API also puts first the object what was typed resolves to, whole (names.ts).

-- Load pg_trgm, so the functions' pg_trgm.similarity_threshold is a setting it defines (as
-- in 0022): unloaded, setting the placeholder takes privileges the migrating role may lack.
select similarity('', '');

-- 3.
create or replace function plain_name(text) returns text
language sql immutable parallel safe as $$
    select btrim(regexp_replace(
        translate(lower(translate($1, 'ÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇØÝ', 'áàâäãåéèêëíìîïóòôöõúùûüñçøý')),
                  'áàâäãåéèêëíìîïóòôöõúùûüñçøý', 'aaaaaaeeeeiiiiooooouuuuncoy'),
        '[^[:alnum:]]+', ' ', 'g'))
$$;

-- 1. A designation as people write it: its Greek letter and its constellation's genitive
--    spelled out, a superscript's leading zero dropped. 'alf Cen A' -> 'Alpha Centauri A',
--    'tet01 Ori C' -> 'Theta1 Orionis C', 'mu. Cep' -> 'Mu Cephei', 'UY Sct' -> 'UY Scuti',
--    'V838 Mon' -> 'V838 Monocerotis', '61 Cyg' -> '61 Cygni', 'e02 Sgr' -> 'e2 Sagittarii'.
--    A variable star's capitals stay ('NU Nor' -> 'NU Normae'). Anything else, as given
--    ('Wolf 359').
create function written_designation(designation text) returns text
language plpgsql immutable strict parallel safe as $fn$
declare
    greek constant jsonb := '{
        "alf": "Alpha", "bet": "Beta", "gam": "Gamma", "del": "Delta", "eps": "Epsilon",
        "zet": "Zeta", "eta": "Eta", "tet": "Theta", "iot": "Iota", "kap": "Kappa",
        "lam": "Lambda", "mu.": "Mu", "nu.": "Nu", "ksi": "Xi", "omi": "Omicron", "pi.": "Pi",
        "rho": "Rho", "sig": "Sigma", "tau": "Tau", "ups": "Upsilon", "phi": "Phi",
        "chi": "Chi", "psi": "Psi", "ome": "Omega"
    }';
    -- The IAU's abbreviations, as SIMBAD writes them, and their genitives.
    genitives constant jsonb := '{
        "And": "Andromedae", "Ant": "Antliae", "Aps": "Apodis", "Aqr": "Aquarii",
        "Aql": "Aquilae", "Ara": "Arae", "Ari": "Arietis", "Aur": "Aurigae", "Boo": "Boötis",
        "Cae": "Caeli", "Cam": "Camelopardalis", "Cnc": "Cancri", "CVn": "Canum Venaticorum",
        "CMa": "Canis Majoris", "CMi": "Canis Minoris", "Cap": "Capricorni", "Car": "Carinae",
        "Cas": "Cassiopeiae", "Cen": "Centauri", "Cep": "Cephei", "Cet": "Ceti",
        "Cha": "Chamaeleontis", "Cir": "Circini", "Col": "Columbae", "Com": "Comae Berenices",
        "CrA": "Coronae Australis", "CrB": "Coronae Borealis", "Crv": "Corvi",
        "Crt": "Crateris", "Cru": "Crucis", "Cyg": "Cygni", "Del": "Delphini",
        "Dor": "Doradus", "Dra": "Draconis", "Equ": "Equulei", "Eri": "Eridani",
        "For": "Fornacis", "Gem": "Geminorum", "Gru": "Gruis", "Her": "Herculis",
        "Hor": "Horologii", "Hya": "Hydrae", "Hyi": "Hydri", "Ind": "Indi", "Lac": "Lacertae",
        "Leo": "Leonis", "LMi": "Leonis Minoris", "Lep": "Leporis", "Lib": "Librae",
        "Lup": "Lupi", "Lyn": "Lyncis", "Lyr": "Lyrae", "Men": "Mensae", "Mic": "Microscopii",
        "Mon": "Monocerotis", "Mus": "Muscae", "Nor": "Normae", "Oct": "Octantis",
        "Oph": "Ophiuchi", "Ori": "Orionis", "Pav": "Pavonis", "Peg": "Pegasi",
        "Per": "Persei", "Phe": "Phoenicis", "Pic": "Pictoris", "Psc": "Piscium",
        "PsA": "Piscis Austrini", "Pup": "Puppis", "Pyx": "Pyxidis", "Ret": "Reticuli",
        "Sge": "Sagittae", "Sgr": "Sagittarii", "Sco": "Scorpii", "Scl": "Sculptoris",
        "Sct": "Scuti", "Ser": "Serpentis", "Sex": "Sextantis", "Tau": "Tauri",
        "Tel": "Telescopii", "Tri": "Trianguli", "TrA": "Trianguli Australis",
        "Tuc": "Tucanae", "UMa": "Ursae Majoris", "UMi": "Ursae Minoris", "Vel": "Velorum",
        "Vir": "Virginis", "Vol": "Volantis", "Vul": "Vulpeculae"
    }';
    -- {star, constellation, component}: 'alf Cen A' -> {'alf', 'Cen', ' A'}
    parts text[] := regexp_match(designation, '^(\S+) (\S+)( .+)?$');
    letter text[];
    star text;
begin
    if parts is null or not genitives ? parts[2] then
        return designation;
    end if;
    star := parts[1];
    letter := regexp_match(star, '^([a-z]{2,3}\.?)([0-9]*)$');
    if letter is not null and greek ? letter[1] then
        star := (greek ->> letter[1]) || ltrim(letter[2], '0');
    else
        star := regexp_replace(star, '^([A-Za-z])0+(?=[0-9])', '\1');
    end if;
    return star || ' ' || (genitives ->> parts[2]) || coalesce(parts[3], '');
end
$fn$;

-- 4.
do $$
declare
    t text;
begin
    for t in select tablename from pg_tables
             where schemaname = 'simbad' and tablename ~ '^ident_r[0-9]+$' loop
        execute format('create index if not exists %I on simbad.%I (oidref) '
                       'where namespace in (''bayer_flamsteed'', ''wolf'', ''ross'', ''variable_star'')',
                       t || '_designations', t);
        execute format('analyze simbad.%I', t);
    end loop;
end
$$;

alter table name_lookup add column written text,
                        add column designation boolean not null default false,
                        add column compact text generated always as (replace(plain, ' ', '')) stored;
update name_lookup set written = identifier;
alter table name_lookup alter column written set not null;

comment on column name_lookup.written is
    'The name as people write it in full, which completion matches and shows: the identifier, '
    'or a designation with its Greek letter and constellation spelled out (written_designation).';
comment on column name_lookup.designation is
    'A designation that serves as a name (Bayer, Flamsteed, variable-star, Wolf, Ross), not a '
    'proper name. Look-alikes compare it as written rather than by its loose key.';
comment on column name_lookup.object_id is
    'The object the name belongs to, merges followed when the table was rebuilt.';

-- 5. Resolution's loose match (0017) still reads names alone, as before: by their letters a
--    designation would answer to a name being typed ("Betel" is BE Tel, "Epsilon Er"
--    EP Ser), where a typo should get suggestions. Unchanged but for that condition.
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
    -- Not designations: by their letters, names being typed find them ("Betel" is BE Tel).
    loose_hits as (
        select n.object_id, n.identifier, n.namespace, n.confidence, 'loose_name' as method,
               n.source_catalog_id
        from q
        join name_lookup n on n.loose = q.loose
        where q.loose <> '' and not n.designation and not exists (select 1 from exact)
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

-- 6. The indexes are built once the rows are in: kept while loading, the trigram index made
--    the rebuild take 22 s locally instead of 9.
create or replace function refresh_name_lookup() returns bigint
language plpgsql as $fn$
declare
    n bigint;
begin
    truncate name_lookup;
    drop index if exists name_lookup_loose, name_lookup_trigrams, name_lookup_written_trigrams;
    insert into name_lookup (loose, norm, plain, written, object_id, identifier, namespace,
                             confidence, source_catalog_id)
    select loose_key(i.identifier), normalize_identifier(i.identifier), plain_name(i.identifier),
           i.identifier, i.object_id, i.identifier, i.namespace, i.confidence, i.source_catalog_id
    from object_identifiers i
    where i.namespace in ('name', 'display_name', 'popular_name') and i.confidence >= 0.9;
    if to_regclass('simbad.ident') is not null then
        insert into name_lookup (loose, norm, plain, written, object_id, identifier, namespace,
                                 confidence, source_catalog_id)
        select loose_key(s.id), s.normalized, plain_name(simbad_display_name(s.id)),
               simbad_display_name(s.id), r.object_id, simbad_display_name(s.id), s.namespace,
               r.confidence, 'simbad'
        from simbad.ident s
        join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = s.oidref::text
        where s.namespace = 'name' and r.confidence >= 0.9;
        -- The designations that serve as names (SIMBAD_NAME_DESIGNATIONS), written out.
        insert into name_lookup (loose, norm, plain, written, designation, object_id, identifier,
                                 namespace, confidence, source_catalog_id)
        select loose_key(s.id), s.normalized, plain_name(d.written), d.written, true, r.object_id,
               d.identifier, s.namespace, r.confidence, 'simbad'
        from simbad.ident s
        cross join lateral (
            select simbad_display_name(s.id) as identifier,
                   written_designation(simbad_display_name(s.id)) as written) d
        join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = s.oidref::text
        where s.namespace in ('bayer_flamsteed', 'wolf', 'ross', 'variable_star')
          and r.confidence >= 0.9;
    end if;
    delete from name_lookup where loose = '';
    if to_regclass('simbad.basic') is not null then
        perform name_lookup_citations();
    end if;
    -- After the citations, which are read from the records of the object as stored.
    update name_lookup n set object_id = o.merged_into
    from astronomical_objects o
    where o.id = n.object_id and o.merged_into is not null;
    create index name_lookup_loose on name_lookup (loose);
    -- Look-alikes: proper names by loose key, designations as written (2.).
    create index name_lookup_trigrams on name_lookup using gin (loose gin_trgm_ops)
        where not designation;
    create index name_lookup_written_trigrams
        on name_lookup using gin (compact gin_trgm_ops) where designation;
    analyze name_lookup;
    select count(*) into n from name_lookup;
    return n;
end
$fn$;

-- How much a name looks like a query (2.), for a typo: a proper name by loose key, a
-- designation as written. `query_loose` and `query_compact` are loose_key(query) and its
-- plain_name with the spaces taken out.
create function name_similarity(n name_lookup, query_loose text, query_compact text)
returns real
language sql immutable parallel safe as $$
    select case when n.designation then similarity(n.compact, query_compact)
                else similarity(n.loose, query_loose) end
$$;

-- How alike a designation must be to count as a look-alike: more than a proper name's 0.3
-- (the functions' pg_trgm.similarity_threshold). Designations are many and built of the same
-- few words, so one letter off is another star: at 0.3, "Siruis" suggested S Gruis (0.40)
-- and "Andromda" AN Andromedae (0.375) before Andromeda. Misspelled designations of well-known
-- stars scored 0.5 ("R Lepores", "Mu Cephii") to 0.82 ("Epsilon Eridanii"), and the wrong
-- stars beside them at most 0.45 ("VY Canis Majoras" against Y Canis Majoris).
create function designation_similarity_min() returns real
language sql immutable parallel safe as $$ select 0.5::real $$;

-- Suggestions compare designations as written, and give them as written; otherwise
-- unchanged from 0018. The two arms of the join match the two partial trigram indexes.
create or replace function suggest_names(query text, max_suggestions integer default 5)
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
        select loose_key(query) as loose, replace(plain_name(query), ' ', '') as compact
    ),
    hits as (
        select distinct on (coalesce(o.merged_into, o.id))
               coalesce(o.merged_into, o.id) as id, n.written,
               name_similarity(n, q.loose, q.compact) as score
        from q
        join name_lookup n
          on (not n.designation and n.loose % q.loose)
          or (n.designation and n.compact % q.compact
              and similarity(n.compact, q.compact) >= designation_similarity_min())
        join astronomical_objects o on o.id = n.object_id
        where length(q.loose) >= 3
        order by coalesce(o.merged_into, o.id), name_similarity(n, q.loose, q.compact) desc,
                 n.written
    ),
    scored as (
        select h.id, o.canonical_name, o.object_type, h.written, h.score::real as score,
               (select max(b.nbref)
                from object_catalog_records r
                -- The case keeps the cast away from other catalogs' keys ('host:...').
                join simbad.basic b on b.oid = case when r.catalog_id = 'simbad'
                                                    then r.record_key::bigint end
                where r.object_id = h.id and r.catalog_id = 'simbad')::integer as citations
        from hits h
        join astronomical_objects o on o.id = h.id
    )
    select id, canonical_name, object_type, written, score, citations
    from scored
    order by score desc, citations desc nulls last, canonical_name
    limit max_suggestions
$fn$;

-- Completion matches and shows each name as written, and compares look-alikes as
-- suggest_names does. Look-alikes are looked for only when nothing else matches, as they were
-- only offered then: compared on every row, they took 30 of 55 ms for "Pro" on the larger
-- table, and alone they use the trigram indexes. Otherwise unchanged from 0022.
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
    matched as (
        select n.object_id, n.written, n.source_catalog_id, n.citations,
               case when starts_with(n.compact, q.compact) then 1
                    when strpos(' ' || n.plain, ' ' || q.plain) > 0 then 2
                    when starts_with(n.loose, q.loose) then 3
                    else 4 end::smallint as rank,
               n.compact = q.compact as exact,
               name_similarity(n, q.loose, q.compact) as score
        from q
        join name_lookup n
          on starts_with(n.compact, q.compact)
          or strpos(' ' || n.plain, ' ' || q.plain) > 0
          or starts_with(n.loose, q.loose)
          or (q.norm <> '' and strpos(' ' || n.norm, ' ' || q.norm) > 0)
        where length(q.loose) >= 2 and length(q.compact) >= 2
    ),
    alike as (
        select n.object_id, n.written, n.source_catalog_id, n.citations, 5::smallint as rank,
               false as exact, name_similarity(n, q.loose, q.compact) as score
        from q
        join name_lookup n
          on (not n.designation and n.loose % q.loose)
          or (n.designation and n.compact % q.compact
              and similarity(n.compact, q.compact) >= designation_similarity_min())
        where length(q.loose) >= 3 and length(q.compact) >= 2
          and not exists (select 1 from matched)
    ),
    hits as (
        select * from matched
        union all
        select * from alike
    ),
    -- Each object once, by its best name (name_lookup's object ids follow merges).
    per_object as (
        select distinct on (h.object_id) h.*
        from hits h
        order by h.object_id, h.rank, h.exact desc, h.score desc, length(h.written), h.written
    ),
    best as (
        select * from per_object p
        order by p.rank, p.exact desc, case when p.rank = 5 then p.score end desc nulls last,
                 p.citations desc nulls last, length(p.written), p.written
        limit max_results
    )
    select b.object_id, o.canonical_name, o.object_type, b.written,
           (case when b.rank in (1, 3) then 1 when b.rank in (2, 4) then 2 else 3 end)::smallint,
           b.score::real, b.citations, b.source_catalog_id
    from best b
    join astronomical_objects o on o.id = b.object_id
    order by b.rank, b.exact desc, case when b.rank = 5 then b.score end desc nulls last,
             b.citations desc nulls last, length(b.written), b.written
$fn$;

select refresh_name_lookup();
