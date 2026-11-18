-- Accounts: people sign in, and an account owns the API keys its members create.
--
-- Sign-in is Better Auth (api/src/auth/), with Google and GitHub. Its four tables are
-- prefixed auth_ and their columns are snake_case; auth.ts maps Better Auth's field names
-- onto them. Its ids are its own random strings, so they are text. An auth_account row is
-- a sign-in method (one per provider a user has linked), not an Arcosmos account.
--
-- An Arcosmos account is what owns keys, and later plans, quotas and billing. Each user
-- gets a personal account the first time they sign in (accounts.personal_user_id). Team
-- accounts, with several members, come later.
--
-- Keys made before accounts had no owner, and are deleted here with the requests they made.
-- First-party keys (api_keys.client) stay: they belong to Arcosmos's own apps, not to an account.

create table auth_user (
    id              text        primary key,
    name            text        not null,
    email           text        not null unique,
    email_verified  boolean     not null default false,
    image           text,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

create table auth_session (
    id          text        primary key,
    -- The session's secret, sent signed in the session cookie.
    token       text        not null unique,
    user_id     text        not null references auth_user (id) on delete cascade,
    expires_at  timestamptz not null,
    ip_address  text,
    user_agent  text,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);
create index auth_session_user on auth_session (user_id);

create table auth_account (
    id                        text        primary key,
    user_id                   text        not null references auth_user (id) on delete cascade,
    provider_id               text        not null,     -- 'google', 'github'
    account_id                text        not null,     -- the user's id at the provider
    -- The provider's tokens, encrypted by Better Auth (account.encryptOAuthTokens).
    access_token              text,
    refresh_token             text,
    id_token                  text,
    access_token_expires_at   timestamptz,
    refresh_token_expires_at  timestamptz,
    scope                     text,
    password                  text,         -- unused: there is no email-and-password sign-in
    created_at                timestamptz not null default now(),
    updated_at                timestamptz not null default now(),
    unique (provider_id, account_id)
);
create index auth_account_user on auth_account (user_id);

-- Short-lived values, such as the OAuth state of a sign-in in progress.
create table auth_verification (
    id          text        primary key,
    identifier  text        not null,
    value       text        not null,
    expires_at  timestamptz not null,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);
create index auth_verification_identifier on auth_verification (identifier);

create table accounts (
    id                uuid        primary key default gen_random_uuid(),
    name              text        not null check (char_length(name) between 1 and 100),
    -- The user whose personal account this is; null for a team account. A user can't be
    -- deleted while their account exists: what happens to its keys has to be decided first.
    personal_user_id  text        unique references auth_user (id),
    created_at        timestamptz not null default now()
);

create table account_members (
    account_id  uuid        not null references accounts (id) on delete cascade,
    user_id     text        not null references auth_user (id) on delete cascade,
    role        text        not null check (role in ('owner', 'member')),
    created_at  timestamptz not null default now(),
    primary key (account_id, user_id)
);
create index account_members_user on account_members (user_id);

-- Keys from before accounts: no owner, no way to manage them once the website keeps keys
-- by account rather than in the browser. Their requests go with them.
delete from api_requests
where api_key_id in (select id from api_keys where client is null);
delete from api_keys where client is null;

alter table api_keys
    add column account_id  uuid references accounts (id),
    -- Who created the key, kept when they leave the account.
    add column created_by  text references auth_user (id) on delete set null,
    -- An account's key, or a first-party client's key: always exactly one.
    add constraint api_keys_owner check ((account_id is null) <> (client is null));

-- An account's keys, newest first.
create index api_keys_by_account on api_keys (account_id, created_at desc, id desc)
    where account_id is not null;
