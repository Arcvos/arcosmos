-- Greek letters before variable-star names: "Mu Cephei" is the star mu Cephei.
--
-- normalize_identifier folds case, so the Greek letters mu and nu share keys with the
-- variable-star (GCVS) names MU and NU: 'mu cep' is both mu Cephei, the Garnet Star, and
-- the unrelated Cepheid MU Cep. That happens in 70 constellations, and only for these two
-- letters: XI and PI aren't valid GCVS names. The two kinds differ only in case, which
-- SIMBAD and the IAU keep: a Bayer letter is lowercase ('* mu. Cep'), a variable-star name
-- in capitals ('V* MU Cep').
--
-- So resolve_identifier gains a rank, letter_match, between confidence and name_match
-- (which compares names ignoring case). A query that writes mu or nu in capitals, as GCVS
-- does ('MU Cep'), matches the objects with a GCVS name written so. Any other way of
-- writing it (mu, Mu, mu., the Greek letter) matches the objects with a Bayer name. For a
-- query with neither letter every candidate gets 0, and the order is as before.
--
-- Otherwise the function is unchanged from 0006. Its result gains a column, so it is
-- dropped and created again.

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
    letter_match       smallint
)
language sql stable parallel safe as $fn$
    with q as (
        select normalize_identifier(query) as key,
               lower(regexp_replace(query, '\s+', '', 'g')) as written,
               -- How the query writes mu or nu, if it does: 'gcvs' in capitals, else 'greek'.
               case when query ~ '(^|[^A-Za-z])(MU|NU)([^A-Za-z]|$)' then 'gcvs'
                    when query ~* '(^|[^A-Za-z])(mu|nu)([^A-Za-z]|$)'
                      or query ~ ('[' || chr(956) || chr(957) || ']') then 'greek'
               end as letters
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
    resolved as (
        select coalesce(m.merged_into, m.id) as id, h.*
        from hits h
        join astronomical_objects m on m.id = h.object_id
    ),
    candidates as (
        select distinct on (o.id)
               o.id, o.canonical_name, o.object_type, h.identifier, h.namespace,
               h.confidence, h.method, h.source_catalog_id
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
               ), 0)::smallint as name_match,
               (case q.letters when 'gcvs' then coalesce(l.gcvs, false)
                               when 'greek' then coalesce(l.greek, false)
                               else false end)::int::smallint as letter_match
        from candidates c
        cross join q
        left join letters l on l.id = c.id
    )
    select id, canonical_name, object_type, identifier, namespace, confidence, method,
           source_catalog_id, name_match, letter_match
    from ranked
    order by confidence desc, letter_match desc, name_match desc, canonical_name
$fn$;
