-- OAuth sign-in for MCP clients (api/src/oauth.ts): Better Auth as the authorization server,
-- so a client such as claude.ai or VS Code can connect to /mcp after the person signs in on
-- the site and allows it, instead of being given a pasted key.
--
-- The tables are those of Better Auth's plugins: `jwt` (its signing keys), and the OAuth
-- provider's (clients, resources, tokens, consents). They are as `node scripts/oauth-schema.ts`
-- (in api/) generates them from the Worker's own options, prefixed auth_ and in snake_case
-- like the other auth_ tables. Ids are Better Auth's random strings, so text.
--
-- Each grant is a connection, stored as a key (api_keys.oauth_client_id): one per account and
-- client, active until revoked. A client's access token names its key, and /mcp acts as that
-- key, so usage, the quota and revocation work as for any key.

-- The keys that sign access tokens. The private key is encrypted with BETTER_AUTH_SECRET.
create table auth_jwks (
    id           text        primary key,
    public_key   text        not null,
    private_key  text        not null,
    created_at   timestamptz not null,
    expires_at   timestamptz,
    alg          text,
    crv          text
);

-- OAuth clients. A client that registers by a Client ID Metadata Document has that URL as
-- its client_id, and its row is kept in step with the document.
create table auth_oauth_client (
    id                                   text        primary key,
    client_id                            text        not null unique,
    client_secret                        text,
    client_discovery_id                  text,
    disabled                             boolean,
    skip_consent                         boolean,
    enable_end_session                   boolean,
    subject_type                         text,
    scopes                               jsonb,
    client_credentials_scopes            jsonb,
    user_id                              text        references auth_user (id) on delete cascade,
    created_at                           timestamptz,
    updated_at                           timestamptz,
    name                                 text,
    uri                                  text,
    icon                                 text,
    contacts                             jsonb,
    tos                                  text,
    policy                               text,
    software_id                          text,
    software_version                     text,
    software_statement                   text,
    redirect_uris                        jsonb       not null,
    post_logout_redirect_uris            jsonb,
    backchannel_logout_uri               text,
    backchannel_logout_session_required  boolean,
    token_endpoint_auth_method           text,
    application_type                     text,
    jwks                                 text,
    jwks_uri                             text,
    grant_types                          jsonb,
    response_types                       jsonb,
    require_pkce                         boolean,
    dpop_bound_access_tokens             boolean,
    reference_id                         text,
    metadata                             jsonb
);
create index auth_oauth_client_user_id_idx on auth_oauth_client (user_id);

-- What tokens can be for (RFC 8707): here, the /mcp endpoint alone.
create table auth_oauth_resource (
    id                                 text        primary key,
    identifier                         text        not null unique,
    name                               text        not null,
    access_token_ttl                   integer,
    refresh_token_ttl                  integer,
    signing_algorithm                  text,
    signing_key_id                     text,
    allowed_scopes                     jsonb,
    custom_claims                      jsonb,
    dpop_bound_access_tokens_required  boolean,
    disabled                           boolean,
    created_at                         timestamptz,
    updated_at                         timestamptz,
    policy_version                     integer,
    metadata                           jsonb
);

create table auth_oauth_client_resource (
    id           text        primary key,
    client_id    text        not null references auth_oauth_client (client_id) on delete cascade,
    resource_id  text        not null references auth_oauth_resource (identifier) on delete cascade,
    metadata     jsonb,
    created_at   timestamptz
);
create unique index auth_oauth_client_resource_client_id_resource_id_uidx
    on auth_oauth_client_resource (client_id, resource_id);
create index auth_oauth_client_resource_resource_id_idx on auth_oauth_client_resource (resource_id);

-- Tokens are stored hashed (the plugin's storeTokens default).
create table auth_oauth_refresh_token (
    id                          text        primary key,
    token                       text        not null unique,
    client_id                   text        not null references auth_oauth_client (client_id) on delete cascade,
    session_id                  text        references auth_session (id) on delete set null,
    user_id                     text        not null references auth_user (id) on delete cascade,
    reference_id                text,
    authorization_code_id       text,
    resources                   jsonb,
    requested_user_info_claims  jsonb,
    expires_at                  timestamptz not null,
    created_at                  timestamptz not null,
    revoked                     timestamptz,
    rotated_at                  timestamptz,
    rotation_replay_response    text,
    rotation_replay_expires_at  timestamptz,
    auth_time                   timestamptz,
    confirmation                jsonb,
    scopes                      jsonb       not null
);
create index auth_oauth_refresh_token_client_id_idx on auth_oauth_refresh_token (client_id);
create index auth_oauth_refresh_token_session_id_idx on auth_oauth_refresh_token (session_id);
create index auth_oauth_refresh_token_user_id_idx on auth_oauth_refresh_token (user_id);
create index auth_oauth_refresh_token_authorization_code_id_idx on auth_oauth_refresh_token (authorization_code_id);

-- Opaque access tokens only. Tokens for /mcp are JWTs, which aren't stored.
create table auth_oauth_access_token (
    id                          text        primary key,
    token                       text        not null unique,
    client_id                   text        not null references auth_oauth_client (client_id) on delete cascade,
    session_id                  text        references auth_session (id) on delete set null,
    user_id                     text        references auth_user (id) on delete cascade,
    reference_id                text,
    authorization_code_id       text,
    resources                   jsonb,
    requested_user_info_claims  jsonb,
    refresh_id                  text        references auth_oauth_refresh_token (id) on delete cascade,
    expires_at                  timestamptz not null,
    created_at                  timestamptz not null,
    revoked                     timestamptz,
    confirmation                jsonb,
    scopes                      jsonb       not null
);
create index auth_oauth_access_token_client_id_idx on auth_oauth_access_token (client_id);
create index auth_oauth_access_token_session_id_idx on auth_oauth_access_token (session_id);
create index auth_oauth_access_token_user_id_idx on auth_oauth_access_token (user_id);
create index auth_oauth_access_token_authorization_code_id_idx on auth_oauth_access_token (authorization_code_id);
create index auth_oauth_access_token_refresh_id_idx on auth_oauth_access_token (refresh_id);

-- What a person has allowed a client to do.
create table auth_oauth_consent (
    id                          text        primary key,
    client_id                   text        not null references auth_oauth_client (client_id) on delete cascade,
    user_id                     text        references auth_user (id) on delete cascade,
    reference_id                text,
    resources                   jsonb,
    requested_user_info_claims  jsonb,
    scopes                      jsonb       not null,
    created_at                  timestamptz not null,
    updated_at                  timestamptz not null
);
create index auth_oauth_consent_client_id_idx on auth_oauth_consent (client_id);
create index auth_oauth_consent_user_id_idx on auth_oauth_consent (user_id);

-- Client assertions already used (private_key_jwt), so none is accepted twice.
create table auth_oauth_client_assertion (
    id          text        primary key,
    expires_at  timestamptz not null
);

-- A connection: the key a client's tokens act as. Its secret is random and never shown.
alter table api_keys add column oauth_client_id text;
create unique index api_keys_one_connection on api_keys (account_id, oauth_client_id)
    where oauth_client_id is not null and revoked_at is null;

select grant_api_writes('insert, update, delete',
    'auth_jwks, auth_oauth_client, auth_oauth_resource, auth_oauth_client_resource, '
    'auth_oauth_refresh_token, auth_oauth_access_token, auth_oauth_consent, auth_oauth_client_assertion');
