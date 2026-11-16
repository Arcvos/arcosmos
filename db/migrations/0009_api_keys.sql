-- API keys, and the record of which key made which request.
--
-- There are no accounts yet. Anyone can create a key, and a key manages only itself: it
-- reads its own usage and revokes itself. Once accounts exist, a key will belong to one
-- (an account_id column), and an account will manage its keys.
--
-- Only a key's SHA-256 is stored, so the full key is shown once, when it is created. A
-- key is 190 random bits, so a fast hash is enough: a slow password hash would add work
-- to every request and protect nothing that brute force could reach.

create table api_keys (
    id             uuid        primary key default gen_random_uuid(),
    name           text        check (char_length(name) <= 100),
    -- The key's first characters ('arc_3fK9xQ'), shown to tell keys apart.
    prefix         text        not null,
    secret_sha256  text        not null unique,     -- hex
    created_at     timestamptz not null default now(),
    revoked_at     timestamptz
);

-- One row per request made with a key to a documented data route. Requests to the key
-- routes themselves (/api-keys/...) aren't recorded, so checking a key's usage doesn't add
-- to it. Requests without a key aren't recorded either: that would be a write on every
-- anonymous request, and Workers observability already counts traffic.
create table api_requests (
    id            bigint      generated always as identity primary key,
    api_key_id    uuid        not null references api_keys (id),
    requested_at  timestamptz not null,
    method        text        not null,
    route         text        not null,     -- as documented: '/objects/{identifier}'
    path          text        not null,     -- as requested, after /api/v1, with its query string
    status        smallint    not null,
    duration_ms   integer     not null
);

-- A key's requests, newest first: its usage summary and its paged request log. Rows are
-- written after each response, so ids can be out of request order; the id only breaks ties.
create index api_requests_by_key on api_requests (api_key_id, requested_at desc, id desc);
