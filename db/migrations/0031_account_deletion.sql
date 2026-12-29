-- Lets people delete their own account (api/src/account/deletion.ts).
--
-- The API deletes a person's keys, their account and their sign-in (auth_user, whose deletes
-- 0012 grants). Everything else that names them references one of those and goes with it, on
-- delete cascade: PostgreSQL runs a cascade as the table's owner, so it needs no grant.
--
-- api_keys.account_id and accounts.personal_user_id still don't cascade. Deleting a person or
-- an account any other way fails while something hangs on it, as before.

select grant_api_writes('delete', 'api_keys, accounts');
