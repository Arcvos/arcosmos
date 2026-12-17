-- GCVS names made of CL and a constellation ('V* CL Tau', 'CL Ori') normalize as they are
-- written, not as SIMBAD's cluster marker before a constellation alone.
--
-- normalize_identifier drops the 'Cl' SIMBAD writes before a cluster's catalog name ('Cl
-- Melotte 22' is Melotte 22; 0004). It dropped the letters CL of 71 GCVS variables too, so
-- 'V* CL Tau' was 'tau', and a constellation's name or abbreviation resolved to its variable:
-- "Orion" to CL Ori, "Tau" to CL Tau (over the Taurus Complex), "Delta" to CL Del.
--
-- Now CL stays when all that follows it is one constellation, however it is written: 'CL Tau',
-- 'CL Tauri' and 'V* CL Tau' are 'cl tau', and 'CL Canis Majoris' (completion's written form,
-- 0024) is 'cl cma'. Of SIMBAD's 13,088 identifiers with the marker (2026-12-17), only those 71
-- change: every other has a catalog name and a number after it, or more words.
--
-- Stored keys: a key changes only where it was one constellation's abbreviation, so the rows
-- are found by index rather than by normalizing all 73 million again. They are SIMBAD's
-- release tables, object_identifiers (a generated column, recomputed by rewriting the row)
-- and name_lookup. The SIMBAD releases whose keys are fixed here record the new function's
-- fingerprint (metadata.normalizer, simbad.py), so the next delta knows they are current and
-- doesn't recompute every key.

create temp table normalizer_before as
    select md5(pg_get_functiondef('normalize_identifier(text)'::regprocedure)) as fingerprint;

-- From 0004, but for `constellations`, `cluster` and the CL kept at the end.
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
    -- SIMBAD's class markers, repeatedly: 'NAME * 2 Cam AB' -> '2 cam ab'.
    loop
        cluster := cluster or s ~ '^\s*cl\s+[a-z]';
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
    -- CL before one constellation alone is a GCVS name ('V* CL Tau', 'CL Tauri'), not the
    -- cluster marker: dropped, a constellation's name would be its variable's key.
    if cluster and cardinality(result) = 1 and result[1] = any(constellations) then
        result := array_prepend('cl', result);
    end if;
    return array_to_string(result, ' ');
end
$fn$;

-- The keys the change gives a new value: each was one constellation's abbreviation.
do $$
declare
    abbreviations constant text[] := array[
        'and', 'ant', 'aps', 'aqr', 'aql', 'ara', 'ari', 'aur', 'boo', 'cae', 'cam', 'cnc',
        'cvn', 'cma', 'cmi', 'cap', 'car', 'cas', 'cen', 'cep', 'cet', 'cha', 'cir', 'col',
        'com', 'cra', 'crb', 'crv', 'crt', 'cru', 'cyg', 'del', 'dor', 'dra', 'equ', 'eri',
        'for', 'gem', 'gru', 'her', 'hor', 'hya', 'hyi', 'ind', 'lac', 'leo', 'lmi', 'lep',
        'lib', 'lup', 'lyn', 'lyr', 'men', 'mic', 'mon', 'mus', 'nor', 'oct', 'oph', 'ori',
        'pav', 'peg', 'per', 'phe', 'pic', 'psc', 'psa', 'pup', 'pyx', 'ret', 'sge', 'sgr',
        'sco', 'scl', 'sct', 'ser', 'sex', 'tau', 'tel', 'tri', 'tra', 'tuc', 'uma', 'umi',
        'vel', 'vir', 'vol', 'vul'];
    t text;
    n bigint;
begin
    for t in select tablename from pg_tables
             where schemaname = 'simbad' and tablename ~ '^ident_r[0-9]+$' loop
        execute format('update simbad.%I set normalized = normalize_identifier(id) '
                       'where normalized = any($1) and normalized <> normalize_identifier(id)', t)
            using abbreviations;
        get diagnostics n = row_count;
        raise notice 'simbad.%: % keys', t, n;
    end loop;

    update object_identifiers set identifier = identifier
    where normalized = any(abbreviations) and normalized <> normalize_identifier(identifier);
    get diagnostics n = row_count;
    raise notice 'object_identifiers: % keys', n;

    update name_lookup set norm = normalize_identifier(identifier)
    where norm = any(abbreviations) and norm <> normalize_identifier(identifier);
    get diagnostics n = row_count;
    raise notice 'name_lookup: % keys', n;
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
