-- Names that found nothing, or the wrong object.
--
-- 1. Empty SIMBAD records give way. SIMBAD holds 72,910 objects with no position, many of
--    them leftovers: 'V* alf Aur' is a record of two papers beside Capella, whose Bayer name
--    is the same. The leftover's own name is 'alf Aur', so it ranked above Capella for
--    "alpha Aurigae", as others did for pi Gruis, delta Lyrae, delta1 Orionis and NGC 4258
--    (M 106). 177 names led to one. resolve_identifier now puts such a record after an
--    object with a position that the query names more exactly, or as exactly if no fewer
--    papers cite it (`standing` 0). It stays among
--    the candidates, and is still found by a name only it has, or by SIMBAD's own spelling
--    ('V* alf Aur').
-- 2. A curated name wins its name (`standing` 2). "30 Doradus" is R136's in SIMBAD, and the
--    Tarantula Nebula's to everyone else: before, only a display name could win a name another
--    object has, and an alias could not.
-- 3. SIMBAD writes the names the IAU approves as 'NAME-IAU Malmok' where it has no plain
--    'NAME' for them. The marker wasn't known, so none of these 366 names resolved. It is
--    now dropped, as 'NAME' is. Their namespace stays 'name-iau', which canonical naming
--    doesn't read: WASP-39 isn't renamed Malmok.
-- 4. Completion offers the IAU's names, and no longer an empty record beside the object it
--    duplicates ("Alpha Aurigae" was offered twice).
--
-- Only keys that begin 'name iau' change, so they are recomputed here, and the releases take
-- the new function's fingerprint, as in 0025.

create temp table normalizer_before as
    select md5(pg_get_functiondef('normalize_identifier(text)'::regprocedure)) as fingerprint;

-- 3. From 0025, but for the marker.
create or replace function normalize_identifier(raw text) returns text
language plpgsql immutable strict parallel safe as $fn$
declare
    s text := lower(translate(raw,
        'ÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇØÝΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ',
        'áàâäãåéèêëíìîïóòôöõúùûüñçøýαβγδεζηθικλμνξοπρστυφχψω'));
    greek constant text[] := array[
        'α', 'alf', 'β', 'bet', 'γ', 'gam', 'δ', 'del', 'ε', 'eps', 'ζ', 'zet', 'η', 'eta',
        'θ', 'tet', 'ι', 'iot', 'κ', 'kap', 'λ', 'lam', 'μ', 'mu', 'ν', 'nu', 'ξ', 'ksi',
        'ο', 'omi', 'π', 'pi', 'ρ', 'rho', 'σ', 'sig', 'ς', 'sig', 'τ', 'tau', 'υ', 'ups',
        'φ', 'phi', 'χ', 'chi', 'ψ', 'psi', 'ω', 'ome'];
    words constant jsonb := '{
        "alpha": "alf", "alp": "alf", "beta": "bet", "gamma": "gam", "delta": "del",
        "epsilon": "eps", "zeta": "zet", "theta": "tet", "iota": "iot", "kappa": "kap",
        "lambda": "lam", "xi": "ksi", "omicron": "omi", "sigma": "sig", "upsilon": "ups",
        "omega": "ome",
        "andromeda": "and", "andromedae": "and", "antlia": "ant", "antliae": "ant",
        "apus": "aps", "apodis": "aps", "aquarius": "aqr", "aquarii": "aqr",
        "aquila": "aql", "aquilae": "aql", "arae": "ara", "aries": "ari", "arietis": "ari",
        "auriga": "aur", "aurigae": "aur", "bootes": "boo", "bootis": "boo",
        "caelum": "cae", "caeli": "cae", "camelopardalis": "cam", "cancer": "cnc",
        "cancri": "cnc", "capricornus": "cap", "capricorni": "cap", "carina": "car",
        "carinae": "car", "cassiopeia": "cas", "cassiopeiae": "cas", "centaurus": "cen",
        "centauri": "cen", "cepheus": "cep", "cephei": "cep", "cetus": "cet", "ceti": "cet",
        "chamaeleon": "cha", "chamaeleontis": "cha", "circinus": "cir", "circini": "cir",
        "columba": "col", "columbae": "col", "corvus": "crv", "corvi": "crv",
        "crater": "crt", "crateris": "crt", "crux": "cru", "crucis": "cru", "cygnus": "cyg",
        "cygni": "cyg", "delphinus": "del", "delphini": "del", "dorado": "dor",
        "doradus": "dor", "draco": "dra", "draconis": "dra", "equuleus": "equ",
        "equulei": "equ", "eridanus": "eri", "eridani": "eri", "fornax": "for",
        "fornacis": "for", "gemini": "gem", "geminorum": "gem", "grus": "gru", "gruis": "gru",
        "hercules": "her", "herculis": "her", "horologium": "hor", "horologii": "hor",
        "hydra": "hya", "hydrae": "hya", "hydrus": "hyi", "hydri": "hyi", "indus": "ind",
        "indi": "ind", "lacerta": "lac", "lacertae": "lac", "leonis": "leo", "lepus": "lep",
        "leporis": "lep", "libra": "lib", "librae": "lib", "lupus": "lup", "lupi": "lup",
        "lynx": "lyn", "lyncis": "lyn", "lyra": "lyr", "lyrae": "lyr", "mensa": "men",
        "mensae": "men", "microscopium": "mic", "microscopii": "mic", "monoceros": "mon",
        "monocerotis": "mon", "musca": "mus", "muscae": "mus", "norma": "nor",
        "normae": "nor", "octans": "oct", "octantis": "oct", "ophiuchus": "oph",
        "ophiuchi": "oph", "orion": "ori", "orionis": "ori", "pavo": "pav", "pavonis": "pav",
        "pegasus": "peg", "pegasi": "peg", "perseus": "per", "persei": "per",
        "phoenix": "phe", "phoenicis": "phe", "pictor": "pic", "pictoris": "pic",
        "pisces": "psc", "piscium": "psc", "puppis": "pup", "pyxis": "pyx", "pyxidis": "pyx",
        "reticulum": "ret", "reticuli": "ret", "sagitta": "sge", "sagittae": "sge",
        "sagittarius": "sgr", "sagittarii": "sgr", "scorpius": "sco", "scorpio": "sco",
        "scorpii": "sco", "sculptor": "scl", "sculptoris": "scl", "scutum": "sct",
        "scuti": "sct", "serpens": "ser", "serpentis": "ser", "sextans": "sex",
        "sextantis": "sex", "taurus": "tau", "tauri": "tau", "telescopium": "tel",
        "telescopii": "tel", "triangulum": "tri", "trianguli": "tri", "tucana": "tuc",
        "tucanae": "tuc", "vela": "vel", "velorum": "vel", "virgo": "vir", "virginis": "vir",
        "volans": "vol", "volantis": "vol", "vulpecula": "vul", "vulpeculae": "vul",
        "gliese": "gj", "gl": "gj", "hipparcos": "hip"
    }';
    phrases constant jsonb := '{
        "canes venatici": "cvn", "canum venaticorum": "cvn",
        "canis major": "cma", "canis majoris": "cma", "canis minor": "cmi",
        "canis minoris": "cmi", "coma berenices": "com", "comae berenices": "com",
        "corona australis": "cra", "coronae australis": "cra", "corona borealis": "crb",
        "coronae borealis": "crb", "leo minor": "lmi", "leonis minoris": "lmi",
        "piscis austrinus": "psa", "piscis austrini": "psa", "triangulum australe": "tra",
        "trianguli australis": "tra", "ursa major": "uma", "ursae majoris": "uma",
        "ursa minor": "umi", "ursae minoris": "umi"
    }';
    -- The 88 constellations' abbreviations, as the words above give them.
    constellations constant text[] := array[
        'and', 'ant', 'aps', 'aqr', 'aql', 'ara', 'ari', 'aur', 'boo', 'cae', 'cam', 'cnc',
        'cvn', 'cma', 'cmi', 'cap', 'car', 'cas', 'cen', 'cep', 'cet', 'cha', 'cir', 'col',
        'com', 'cra', 'crb', 'crv', 'crt', 'cru', 'cyg', 'del', 'dor', 'dra', 'equ', 'eri',
        'for', 'gem', 'gru', 'her', 'hor', 'hya', 'hyi', 'ind', 'lac', 'leo', 'lmi', 'lep',
        'lib', 'lup', 'lyn', 'lyr', 'men', 'mic', 'mon', 'mus', 'nor', 'oct', 'oph', 'ori',
        'pav', 'peg', 'per', 'phe', 'pic', 'psc', 'psa', 'pup', 'pyx', 'ret', 'sge', 'sgr',
        'sco', 'scl', 'sct', 'ser', 'sex', 'tau', 'tel', 'tri', 'tra', 'tuc', 'uma', 'umi',
        'vel', 'vir', 'vol', 'vul'];
    cluster boolean := false;
    tokens text[];
    result text[] := '{}';
    t text;
    n int;
    i int := 1;
begin
    -- SIMBAD's class markers, repeatedly: 'NAME * 2 Cam AB' -> '2 cam ab',
    -- 'NAME-IAU Malmok' -> 'malmok'.
    loop
        cluster := cluster or s ~ '^\s*cl\s+[a-z]';
        t := regexp_replace(s, '^\s*(name(?:-iau)?\s+|[a-z]{0,4}\*+\s*|cl\s+(?=[a-z]))', '');
        exit when t = s;
        s := t;
    end loop;

    for k in 1 .. array_length(greek, 1) by 2 loop
        s := replace(s, greek[k], ' ' || greek[k + 1] || ' ');
    end loop;
    s := translate(s, 'áàâäãåéèêëíìîïóòôöõúùûüñçøý¹²³⁴⁵⁶⁷⁸⁹⁰−',
                      'aaaaaaeeeeiiiiooooouuuuncoy1234567890-');
    s := regexp_replace(s, '[''’`"]', '', 'g');
    s := regexp_replace(s, '\mgaia\s*e?dr', 'gaia dr', 'g');

    s := regexp_replace(s, '\+\s*(?=\d)', ' ^ ', 'g');
    s := regexp_replace(s, '(\d)\s*-\s*(?=\d)', '\1 ~ ', 'g');
    s := regexp_replace(s, '\m(bd|cd|cpd)\s*-\s*(?=\d)', '\1 ~ ', 'g');

    tokens := array(select m[1] from regexp_matches(s, '(\d+(?:\.\d+)?|[a-z]+|[~^])', 'g') as m);
    n := coalesce(array_length(tokens, 1), 0);

    while i <= n loop
        t := tokens[i];
        if i < n and phrases ? (t || ' ' || tokens[i + 1]) then
            result := result || (phrases ->> (t || ' ' || tokens[i + 1]));
            i := i + 2;
            continue;
        end if;
        if t ~ '^\d' then
            t := regexp_replace(t, '^0+(?=\d)', '');
        elsif t = 'j' and i < n and tokens[i + 1] ~ '^\d' then
            i := i + 1;
            continue;
        elsif t = '~' then
            t := '-';
        elsif t = '^' then
            t := '+';
        elsif words ? t then
            t := words ->> t;
        end if;
        result := result || t;
        i := i + 1;
    end loop;
    -- CL before one constellation alone is a GCVS name ('V* CL Tau', 'CL Tauri'), not the
    -- cluster marker: dropped, a constellation's name would be its variable's key.
    if cluster and cardinality(result) = 1 and result[1] = any(constellations) then
        result := array_prepend('cl', result);
    end if;
    return array_to_string(result, ' ');
end
$fn$;

-- From 0004, but for the marker.
create or replace function simbad_display_name(raw text) returns text
language sql immutable strict parallel safe as $fn$
    select regexp_replace(
               regexp_replace(btrim(regexp_replace(raw, '\s+', ' ', 'g')),
                              '^((NAME(-IAU)?|[A-Za-z]{0,4}\*+) )+', ''),
               '^Cl (?=[A-Za-z])', '')
$fn$;

-- From 0004, but for 'name-iau', which it gave before by reading the marker as a catalog's.
create or replace function simbad_namespace(raw text) returns text
language sql immutable strict parallel safe as $fn$
    select case
        when raw ~ '^NAME\s' then 'name'
        when raw ~ '^NAME-IAU\s' then 'name-iau'      -- 'NAME-IAU Malmok'
        when raw ~ '^\*\s' then 'bayer_flamsteed'      -- '* alf Cen', '* 51 Peg'
        when raw ~ '^\*\*\s' then 'double_star'        -- '** STF 2272'
        when raw ~ '^V\*\s' then 'variable_star'       -- GCVS names
        when raw ~ '^Cl\*\s' then 'cluster_member'     -- 'Cl* NGC 2516 SKV 123'
        when raw ~* '^gaia\s*e?dr3\s' then 'gaia_dr3'  -- EDR3 and DR3 share one source list
        when raw ~* '^gaia\s*dr2\s' then 'gaia_dr2'
        when raw ~* '^(gj|gl)\s' then 'gj'
        else lower(coalesce(substring(simbad_display_name(raw) from '^\S+'), raw))
    end
$fn$;

-- The keys that change, found by the index: whatever the collation makes of the space, they
-- sort between 'name ia' and 'name ib'. And an index on these names, so completion's table
-- reads 366 rows rather than every identifier; the SIMBAD ingest builds it for new releases.
do $$
declare
    t text;
    n bigint;
begin
    for t in select tablename from pg_tables
             where schemaname = 'simbad' and tablename ~ '^ident_r[0-9]+$' loop
        execute format('update simbad.%I set normalized = normalize_identifier(id) '
                       'where normalized between ''name ia'' and ''name ib'' '
                       'and starts_with(normalized, ''name iau '') '
                       'and normalized <> normalize_identifier(id)', t);
        get diagnostics n = row_count;
        raise notice 'simbad.%: % keys', t, n;
        execute format('create index if not exists %I on simbad.%I (oidref) '
                       'where namespace = ''name-iau''', t || '_iau_names', t);
    end loop;

    update object_identifiers set identifier = identifier
    where normalized between 'name ia' and 'name ib' and starts_with(normalized, 'name iau ');
    get diagnostics n = row_count;
    raise notice 'object_identifiers: % keys', n;
end
$$;

-- Every key of these releases is now the new function's.
update catalog_releases r
set metadata = jsonb_set(r.metadata, '{normalizer}',
                         to_jsonb(md5(pg_get_functiondef('normalize_identifier(text)'::regprocedure))))
from normalizer_before b
where r.catalog_id = 'simbad'
  and r.metadata ->> 'normalizer' = b.fingerprint
  and to_regclass(format('simbad.%I', 'ident_' || 'r'
                         || regexp_replace(lower(r.release_identifier), '[^a-z0-9]', '', 'g')))
      is not null;

drop table normalizer_before;

-- 1 and 2. From 0024, but for `standing`, which ranks first. The function gains a column, so
-- it is made anew; a caller that doesn't know the column still works. Its body isn't checked
-- here, so that a database with no SIMBAD release yet, and so no simbad.ident or simbad.basic,
-- can take this migration.
set local check_function_bodies = off;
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
    loose              boolean,
    standing           smallint
)
language sql stable parallel safe as $fn$
    with q as (
        select normalize_identifier(query) as key,
               loose_key(query) as loose,
               lower(regexp_replace(query, '\s+', '', 'g')) as written,
               regexp_replace(query, '\s+', '', 'g') as as_typed,
               -- How the query writes mu or nu, if it does: 'gcvs' in capitals, else 'greek'.
               case when query ~ '(^|[^A-Za-z])(MU|NU)([^A-Za-z]|$)' then 'gcvs'
                    when query ~* '(^|[^A-Za-z])(mu|nu)([^A-Za-z]|$)'
                      or query ~ ('[' || chr(956) || chr(957) || ']') then 'greek'
               end as letters
    ),
    exact as (
        select i.object_id, i.identifier, i.identifier as raw, i.namespace, i.confidence,
               i.method, i.source_catalog_id
        from q
        join object_identifiers i on i.normalized = q.key
        where q.key <> ''
        union all
        select r.object_id, simbad_display_name(s.id), s.id, s.namespace, r.confidence,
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
        select n.object_id, n.identifier, n.identifier as raw, n.namespace, n.confidence,
               'loose_name' as method, n.source_catalog_id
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
               h.confidence, h.method, h.source_catalog_id, h.loose,
               o.ra_deg is not null as placed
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
    -- How exactly the query writes one of an object's identifiers: 3 whole and letter for
    -- letter ('V* alf Aur'), 2 whole but for capitals, 1 letter for letter without SIMBAD's
    -- marker ('alf Aur'), 0 only by its key. Capitals tell cluster members apart ('VH A', 'VH a').
    -- And whether the query is one of its curated names.
    writings as (
        select h.id,
               max(case when regexp_replace(h.raw, '\s+', '', 'g') = q.as_typed then 3
                        when lower(regexp_replace(h.raw, '\s+', '', 'g')) = q.written then 2
                        when regexp_replace(h.identifier, '\s+', '', 'g') = q.as_typed then 1
                        else 0 end) as exactness,
               bool_or(h.source_catalog_id = 'names' and not h.loose) as curated
        from resolved h
        cross join q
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
    ),
    -- An empty SIMBAD record gives way to an object with a position that the query names more
    -- exactly, or as exactly if no fewer papers cite it. Objects with no SIMBAD record (the Sun's planets) aren't empty.
    standings as (
        select r.*,
               (case when w.curated then 2
                     when not r.placed
                          and exists (select 1 from simbad_records s where s.id = r.id)
                          and exists (
                              select 1
                              from ranked p
                              join writings pw on pw.id = p.id
                              where p.placed and p.confidence >= 0.9
                                and p.letter_match >= r.letter_match
                                and (pw.exactness > w.exactness
                                     or (pw.exactness = w.exactness
                                         and coalesce(p.citations, 0) >= coalesce(r.citations, 0))))
                         then 0
                     else 1 end)::smallint as standing
        from ranked r
        join writings w on w.id = r.id
    )
    select id, canonical_name, object_type, identifier, namespace, confidence, method,
           source_catalog_id, name_match, letter_match, citations, loose, standing
    from standings
    order by standing desc, confidence desc, letter_match desc, name_match desc,
             citations desc nulls last, canonical_name
$fn$;

set local check_function_bodies = on;

-- 4. From 0024, but for the IAU's names and the empty records' designations.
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
        -- The IAU's names ('NAME-IAU Malmok'), but where the object has the name already.
        insert into name_lookup (loose, norm, plain, written, object_id, identifier, namespace,
                                 confidence, source_catalog_id)
        select loose_key(s.id), s.normalized, plain_name(simbad_display_name(s.id)),
               simbad_display_name(s.id), r.object_id, simbad_display_name(s.id), s.namespace,
               r.confidence, 'simbad'
        from simbad.ident s
        join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = s.oidref::text
        where s.namespace = 'name-iau' and r.confidence >= 0.9
          and not exists (select 1 from object_identifiers i
                          where i.object_id = r.object_id and i.normalized = s.normalized);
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
    -- An empty SIMBAD record (no position) under a designation an object with a position has
    -- too, written alike: a second "Alpha Aurigae" beside Capella's. resolve_identifier
    -- prefers the other.
    delete from name_lookup n
    using astronomical_objects o
    where o.id = n.object_id and n.designation and o.ra_deg is null
      and exists (select 1
                  from name_lookup other
                  join astronomical_objects p on p.id = other.object_id
                  where other.norm = n.norm and other.written = n.written
                    and other.object_id <> n.object_id and p.ra_deg is not null);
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

select refresh_name_lookup();
