-- SIMBAD hosted in PostgreSQL (schema simbad, loaded by `pnpm ingest simbad`):
-- SIMBAD's naming conventions in name normalization, object types beyond stars and
-- planets, merged objects, and name resolution through the hosted identifier table.


-- 1. Names. SIMBAD marks object classes with tokens that aren't part of a designation:
--    'NAME' before proper names, and a code with '*' before others ('V*' variable star,
--    'SV*', 'EM*', 'Cl*' cluster member; plain '*' and '**' were already dropped as
--    separators). They can stack: 'NAME * 2 Cam AB'. Star clusters carry 'Cl' before
--    their catalog name ('Cl Melotte 22'), but not before coordinates ('Cl 0024+1654').
--      'V* V645 Cen'            -> 'v 645 cen'      (= 'V645 Cen')
--      'NAME Proxima Centauri'  -> 'proxima cen'    (= 'Proxima Centauri')
--      'Cl Melotte   22'        -> 'melotte 22'     (= 'Melotte 22')
--    Otherwise unchanged from 0003_identity.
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
    tokens text[];
    result text[] := '{}';
    t text;
    n int;
    i int := 1;
begin
    -- SIMBAD's class markers, repeatedly: 'NAME * 2 Cam AB' -> '2 cam ab'.
    loop
        t := regexp_replace(s, '^\s*(name\s+|[a-z]{0,4}\*+\s*|cl\s+(?=[a-z]))', '');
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
    return array_to_string(result, ' ');
end
$fn$;

-- Stored keys were computed by the previous version; rewriting a row recomputes them.
update object_identifiers set identifier = identifier;


-- 2. SIMBAD identifiers as people write them: padding collapsed and class markers
--    dropped. 'NAME Proxima Centauri' -> 'Proxima Centauri', '* alf CMa' -> 'alf CMa',
--    'V* V645 Cen' -> 'V645 Cen', 'M  31' -> 'M 31', 'Cl Melotte   22' -> 'Melotte 22'.
create function simbad_display_name(raw text) returns text
language sql immutable strict parallel safe as $fn$
    select regexp_replace(
               regexp_replace(btrim(regexp_replace(raw, '\s+', ' ', 'g')),
                              '^((NAME|[A-Za-z]{0,4}\*+) )+', ''),
               '^Cl (?=[A-Za-z])', '')
$fn$;

-- The kind of identifier, in object_identifiers' namespaces where they overlap
-- (name, gaia_dr3, gaia_dr2, hip, hd, gj, tic), otherwise the catalog acronym.
create function simbad_namespace(raw text) returns text
language sql immutable strict parallel safe as $fn$
    select case
        when raw ~ '^NAME\s' then 'name'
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

-- Coarse object type from a SIMBAD object type and its place in SIMBAD's hierarchy
-- (simbad.otypedef.path, e.g. '* > ** > BY*'). Candidate types ('Pl?', 'G?') stay
-- unclassified rather than being reported as what they might be.
create function simbad_object_type(otype text, path text, is_candidate integer) returns text
language sql immutable parallel safe as $fn$
    select case
        when is_candidate = 1 then null
        when otype = 'Pl' then 'planet'
        when otype = 'BD*' then 'brown_dwarf'
        when otype = '**' then 'multiple_star'
        when otype = 'BH' then 'black_hole'
        -- Filed under stars in SIMBAD's hierarchy, but not stars.
        when otype in ('PN', 'HH', 'out') then 'nebula'
        when otype in ('SN*', 'ev', 'GWE', 'Lev', 'rB', 'gB') then 'transient'
        when otype in ('LeG', 'LeQ') then 'galaxy'
        else case split_part(path, ' > ', 1)
            when '*' then 'star'
            when 'G' then 'galaxy'
            when 'GrG' then 'galaxy_group'
            when 'PaG' then 'galaxy_group'
            when 'IG' then 'galaxy_group'
            when 'ClG' then 'galaxy_cluster'
            when 'SCG' then 'galaxy_cluster'
            when 'PCG' then 'galaxy_cluster'
            when 'Cl*' then 'star_cluster'
            when 'As*' then 'stellar_association'
            when 'ISM' then 'nebula'
            when 'PoC' then 'nebula'
        end
    end
$fn$;


-- 3. Objects: more types, which source set the type, and merges. An object merged
--    into another is kept (ids are permanent) and resolves to the one it joined.
alter table astronomical_objects
    drop constraint astronomical_objects_object_type_check,
    add constraint astronomical_objects_object_type_check check (object_type in (
        'star', 'brown_dwarf', 'multiple_star', 'planet', 'star_cluster',
        'stellar_association', 'nebula', 'galaxy', 'galaxy_group', 'galaxy_cluster',
        'black_hole', 'transient')),
    add column object_type_catalog_id text references catalogs (id),
    add column merged_into uuid references astronomical_objects (id),
    add constraint astronomical_objects_not_merged_into_self check (merged_into <> id);

update astronomical_objects o
set object_type_catalog_id = r.catalog_id
from object_catalog_records r
where r.object_id = o.id and r.match_method = 'catalog_record' and o.object_type is not null;

create index astronomical_objects_merged_into on astronomical_objects (merged_into)
    where merged_into is not null;


-- 4. Placeholder for the hosted identifier table, so resolve_identifier works before
--    the first SIMBAD load. Loading a release replaces it with the real view.
create schema if not exists simbad;
create view simbad.ident as
    select null::bigint as catalog_release_id, null::bigint as oidref, null::text as id,
           null::text as normalized, null::text as namespace,
           null::bigint as fetched_release_id
    where false;


-- 5. Resolution also searches SIMBAD's identifiers. They stay in simbad.ident (about
--    70 million rows) instead of being copied into object_identifiers; each SIMBAD
--    object reaches its object through object_catalog_records.
create or replace function resolve_identifier(query text)
returns table (
    object_id          uuid,
    canonical_name     text,
    object_type        text,
    matched_identifier text,
    namespace          text,
    confidence         real,
    method             text,
    source_catalog_id  text
)
language sql stable parallel safe as $fn$
    with hits as (
        select i.object_id, i.identifier, i.namespace, i.confidence, i.method,
               i.source_catalog_id
        from object_identifiers i
        where i.normalized = normalize_identifier(query)
        union all
        select r.object_id, simbad_display_name(s.id), s.namespace, r.confidence,
               'simbad_identifier', 'simbad'
        from simbad.ident s
        join object_catalog_records r on r.catalog_id = 'simbad'
                                     and r.record_key = s.oidref::text
        where s.normalized = normalize_identifier(query)
    )
    select * from (
        select distinct on (o.id)
               o.id, o.canonical_name, o.object_type, h.identifier, h.namespace,
               h.confidence, h.method, h.source_catalog_id
        from hits h
        join astronomical_objects m on m.id = h.object_id
        join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
        order by o.id, h.confidence desc, h.source_catalog_id
    ) candidates
    order by confidence desc, canonical_name
$fn$;
