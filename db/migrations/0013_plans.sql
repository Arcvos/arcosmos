-- Plans and monthly quotas.
--
-- Every account has a plan. A plan sets how many requests the account's keys may make a
-- month (counted across all of them), the burst rate they share, and how many unrevoked
-- keys the account may hold. Prices aren't here: billing comes later, and until then paid
-- plans are assigned by hand (`pnpm ingest plan`).
--
-- account_usage counts each account's requests per calendar month, in UTC. The API adds a
-- request after its response (api/src/v1/quota.ts), and reads the month's count with the
-- key, in the query that authenticates every request. The month is the row's key, so a new
-- month starts at zero with no reset job, and past months stay as monthly totals.

create table plans (
    id                text    primary key check (id ~ '^[a-z][a-z0-9-]{0,31}$'),
    name              text    not null,
    monthly_requests  bigint  not null check (monthly_requests > 0),
    -- Which burst limit the account's keys share: a Workers rate-limit binding each
    -- (RL_FREE, RL_STARTER, RL_PRO, RL_TEAM in api/wrangler.jsonc).
    rate_tier         text    not null check (rate_tier in ('free', 'starter', 'pro', 'team')),
    max_active_keys   integer not null check (max_active_keys > 0)
);

insert into plans (id, name, monthly_requests, rate_tier, max_active_keys) values
    ('free',    'Free',            10000,    'free',    2),
    ('starter', 'Starter',         250000,   'starter', 5),
    ('pro',     'Pro',             2000000,  'pro',     10),
    -- Not offered yet: it needs accounts with several members.
    ('team',    'Team',            10000000, 'team',    25),
    -- Free access for research groups in the pilot, with Pro's limits.
    ('pilot',   'Research pilot',  2000000,  'pro',     10);

alter table accounts
    add column plan_id text not null default 'free' references plans (id);

create table account_usage (
    account_id  uuid    not null references accounts (id) on delete cascade,
    -- The month's first day, in UTC.
    period      date    not null check (extract(day from period) = 1),
    requests    bigint  not null default 0 check (requests >= 0),
    primary key (account_id, period)
);

select grant_api_writes('insert, update', 'account_usage');
