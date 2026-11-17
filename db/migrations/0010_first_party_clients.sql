-- First-party clients: Arcosmos's own apps, calling the API with keys of their own.
--
-- Every API route now needs a key. The website and its demo apps call the API from their
-- servers on behalf of their visitors, with a key marked here by `client` (its name, such
-- as 'arcosmos-web'). Such a key may say which visitor a request is for, so each visitor
-- gets their own rate limit, and which app made it. Only a first-party key may create keys
-- until accounts exist. `pnpm ingest client-key <name>` creates or rotates one.

alter table api_keys
    add column client text check (client ~ '^[a-z][a-z0-9-]{0,62}$');

-- One active key per client. A rotated key's revoked row keeps the client's name, so the
-- requests it made still say whose they were.
create unique index api_keys_active_client on api_keys (client)
    where client is not null and revoked_at is null;

-- For a first-party key: which of its apps made the request ('lookup', 'system').
alter table api_requests
    add column client_app text check (client_app ~ '^[a-z][a-z0-9-]{0,31}$');
