-- Runs just before migration 0017, in its transaction, on a database that hasn't applied it
-- yet (migrate() in ingest/src/arcosmos_ingest/db.py; AGENTS.md, Migrations on an empty
-- database). A database past 0017 never sees it.
--
-- 0017 to 0024 read columns of simbad.basic that only a SIMBAD harvest creates. They were
-- written on a database that had one, so on an empty database, where simbad.basic is still
-- 0005's three-column placeholder, 0017 failed and nothing after it could be applied. This
-- gives the placeholder those columns, still with no rows. Loading a SIMBAD release drops the
-- view and creates the real one, as it did before.
do $$
begin
    if to_regclass('simbad.basic') is not null and not exists (
        select from pg_attribute
        where attrelid = 'simbad.basic'::regclass and attname = 'nbref' and not attisdropped
    ) then
        create or replace view simbad.basic as
            select null::bigint as catalog_release_id, null::bigint as oid,
                   null::text as main_id,
                   null::double precision as ra, null::double precision as dec,
                   null::double precision as pmra, null::double precision as pmdec,
                   null::integer as nbref
            where false;
    end if;
end
$$;
