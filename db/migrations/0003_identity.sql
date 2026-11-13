-- Object identity: canonical objects, the catalog records and identifiers attached to
-- them, relations between objects, and name normalization and resolution.
--
-- Objects are permanent. Their ids never depend on a catalog, so they survive new
-- catalog releases (and Gaia DR3 -> DR4). Only objects that are named, resolved or
-- matched get a row; anonymous Gaia sources stay in their catalogs.

-- Ingestion runs can now belong to jobs that aren't a single catalog, like identity sync.
alter table ingestion_runs
    alter column catalog_id drop not null,
    add column job text not null default 'catalog_release';


-- Lookup key for an identifier, so spelling variants of one designation compare equal:
--   'Proxima Centauri b' and 'Proxima Cen b'    -> 'proxima cen b'
--   'Gliese 551', 'Gl 551', 'GJ551'             -> 'gj 551'
--   'Barnard''s Star'                           -> 'barnards star'
--   'α Cen', 'alpha Centauri'                   -> 'alf cen'
--   'Gaia EDR3 123' (same source list as DR3)   -> 'gaia dr 3 123'
--   'WISE J0855-0714', 'WISE 0855−0714'         -> 'wise 855 - 714'
-- Signs are kept where they carry meaning (coordinate names, BD/CD/CPD zones), so
-- 'BD+20 307' and 'BD-20 307' stay distinct. Everything else that isn't a letter or a
-- digit separates tokens, and letter/digit boundaries split tokens ('GJ1214b').
create function normalize_identifier(raw text) returns text
language plpgsql immutable strict parallel safe as $fn$
declare
    -- Accented and Greek capitals are lowercased explicitly so the result doesn't depend
    -- on the database locale (lower() alone only handles them in some locales).
    s text := lower(translate(raw,
        'ÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇØÝΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ',
        'áàâäãåéèêëíìîïóòôöõúùûüñçøýαβγδεζηθικλμνξοπρστυφχψω'));
    greek constant text[] := array[
        'α', 'alf', 'β', 'bet', 'γ', 'gam', 'δ', 'del', 'ε', 'eps', 'ζ', 'zet', 'η', 'eta',
        'θ', 'tet', 'ι', 'iot', 'κ', 'kap', 'λ', 'lam', 'μ', 'mu', 'ν', 'nu', 'ξ', 'ksi',
        'ο', 'omi', 'π', 'pi', 'ρ', 'rho', 'σ', 'sig', 'ς', 'sig', 'τ', 'tau', 'υ', 'ups',
        'φ', 'phi', 'χ', 'chi', 'ψ', 'psi', 'ω', 'ome'];
    -- Single tokens: Greek letter names, constellation names (nominative and genitive)
    -- to IAU abbreviations, and catalog synonyms.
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
    -- Two-word constellation names.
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
    for k in 1 .. array_length(greek, 1) by 2 loop
        s := replace(s, greek[k], ' ' || greek[k + 1] || ' ');
    end loop;
    s := translate(s, 'áàâäãåéèêëíìîïóòôöõúùûüñçøý¹²³⁴⁵⁶⁷⁸⁹⁰−',
                      'aaaaaaeeeeiiiiooooouuuuncoy1234567890-');
    s := regexp_replace(s, '[''’`"]', '', 'g');
    -- 'GaiaDR3', 'Gaia EDR3' -> 'gaia dr3'. EDR3 and DR3 share one source list.
    s := regexp_replace(s, '\mgaia\s*e?dr', 'gaia dr', 'g');

    -- Mark signs that carry meaning: '^' for plus, '~' for minus. Other '+'/'-' separate.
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
            t := regexp_replace(t, '^0+(?=\d)', '');      -- 'GJ 0551' = 'GJ 551'
        elsif t = 'j' and i < n and tokens[i + 1] ~ '^\d' then
            i := i + 1;                                     -- J2000 marker: 'WISE J0855' = 'WISE 0855'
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


create table astronomical_objects (
    id                   uuid primary key default gen_random_uuid(),
    canonical_name       text not null,            -- best identifier available; recomputed on sync
    -- Null until a source classifies it. CNS5 and host stars mix stars, brown dwarfs,
    -- white dwarfs and pulsars without a type column, so they aren't guessed.
    object_type          text check (object_type in ('star', 'planet')),
    ra_deg               double precision,
    dec_deg              double precision,
    coord_frame          text,
    coord_epoch          double precision,          -- Julian year; null when the source doesn't say
    -- Where the position comes from.
    position_catalog_id  text references catalogs (id),
    position_release_id  bigint references catalog_releases (id),
    position_source_row  integer,
    created_at           timestamptz not null default now(),
    updated_at           timestamptz not null default now()
);

-- Which catalog records describe each object. record_key is the record's identity within
-- its catalog and stays the same across releases (a CNS5 number, a Gaia source id, a
-- planet name), so a new release maps onto the same objects.
create table object_catalog_records (
    catalog_id    text not null references catalogs (id),
    record_key    text not null,
    object_id     uuid not null references astronomical_objects (id),
    release_id    bigint not null references catalog_releases (id),  -- latest release seen in
    source_row    integer,                                           -- row in that release
    match_method  text not null,       -- 'catalog_record' when the record created the object
    confidence    real not null check (confidence > 0 and confidence <= 1),
    first_seen_at timestamptz not null default now(),
    last_seen_at  timestamptz not null default now(),
    primary key (catalog_id, record_key)
);
create index object_catalog_records_object on object_catalog_records (object_id);

-- Identifiers asserted for objects, one row per (object, identifier, asserting source),
-- so the same alias from two catalogs keeps both provenances. An identifier can point at
-- several objects; resolution ranks them by confidence instead of forcing one answer.
create table object_identifiers (
    id                 bigint generated always as identity primary key,
    object_id          uuid not null references astronomical_objects (id),
    namespace          text not null,   -- gaia_dr3, gaia_dr2, hip, hd, tic, gj, cns5, name
    identifier         text not null,   -- display form, e.g. 'HIP 70890'
    normalized         text not null generated always as (normalize_identifier(identifier)) stored,
    confidence         real not null check (confidence > 0 and confidence <= 1),
    method             text not null,
    source_catalog_id  text not null references catalogs (id),
    source_release_id  bigint references catalog_releases (id),
    source_row         integer,
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now()
);
create unique index object_identifiers_assertion
    on object_identifiers (object_id, namespace, normalized, source_catalog_id);
create index object_identifiers_normalized on object_identifiers (normalized);

create table object_relations (
    object_id          uuid not null references astronomical_objects (id),
    relation           text not null check (relation in ('orbits')),
    related_object_id  uuid not null references astronomical_objects (id),
    confidence         real not null check (confidence > 0 and confidence <= 1),
    method             text not null,
    source_catalog_id  text not null references catalogs (id),
    source_release_id  bigint references catalog_releases (id),
    source_row         integer,
    primary key (object_id, relation, related_object_id, source_catalog_id)
);
create index object_relations_related on object_relations (related_object_id, relation);


-- Candidate objects for a name or designation, best first. More than one row means the
-- identifier is ambiguous; the caller decides what to do with that.
create function resolve_identifier(query text)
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
    select * from (
        select distinct on (o.id)
               o.id, o.canonical_name, o.object_type, i.identifier, i.namespace,
               i.confidence, i.method, i.source_catalog_id
        from object_identifiers i
        join astronomical_objects o on o.id = i.object_id
        where i.normalized = normalize_identifier(query)
        order by o.id, i.confidence desc, i.source_catalog_id
    ) candidates
    order by confidence desc, canonical_name
$fn$;
