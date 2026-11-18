-- The writes the API makes, granted to one group role.
--
-- Migrations run as an administrative role, which owns the tables. The API connects as a
-- role of its own that reads everything (pg_read_all_data on PlanetScale) and writes only
-- what it must. Before this migration those writes were granted to the API role by hand,
-- table by table, and a new table the API writes to failed in production until someone
-- granted it (0011's auth tables did).
--
-- From here on, a migration that adds or changes what the API writes grants it to
-- arcosmos_api_writer in the same file, with grant_api_writes() below. The API's role
-- joins the group once, by hand, since its name differs between environments:
--
--     grant arcosmos_api_writer to "pscale_api_<id>";   -- the generated name before the dot
--
-- The group is created where the migrating role may create roles, as PlanetScale's default
-- role may. A local database's owner usually may not, and needs no grants anyway: the API
-- connects as that owner. There the group isn't created and grant_api_writes() does nothing.

do $$
begin
    if exists (select from pg_roles where rolname = 'arcosmos_api_writer') then
        return;
    end if;
    if (select rolcreaterole or rolsuper from pg_roles where rolname = current_user) then
        create role arcosmos_api_writer nologin;
    else
        raise notice 'arcosmos_api_writer not created: % may not create roles', current_user;
    end if;
end
$$;

-- Grants `privileges` on `objects` to arcosmos_api_writer, when the group exists.
-- Example: select grant_api_writes('insert, update', 'account_usage');
create function grant_api_writes(privileges text, objects text) returns void
language plpgsql as $$
begin
    if exists (select from pg_roles where rolname = 'arcosmos_api_writer') then
        execute format('grant %s on %s to arcosmos_api_writer', privileges, objects);
    end if;
end
$$;

-- Keys: created, revoked (db/migrations/0009, 0010, 0011).
select grant_api_writes('insert, update', 'api_keys');
-- The request log, written after each response.
select grant_api_writes('insert', 'api_requests');
select grant_api_writes('usage', 'sequence api_requests_id_seq');
-- Sign-in: Better Auth writes all four of its tables, and deletes sessions and used
-- sign-in state.
select grant_api_writes('insert, update, delete', 'auth_user, auth_session, auth_account, auth_verification');
-- Personal accounts, made on first sign-in. Creating a key locks its account's row
-- (select ... for update), which needs update.
select grant_api_writes('insert, update', 'accounts');
select grant_api_writes('insert', 'account_members');
