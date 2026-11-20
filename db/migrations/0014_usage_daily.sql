-- Usage as daily counts, in place of a row for every request.
--
-- api_requests (0009) held one row per request made with a customer's key. It grew with
-- traffic, and nothing pruned it. What reads usage needs only counts: GET /account (by day,
-- status, route and key over 30 days) and GET /api-keys/{id} (by route, with the first and
-- last request). So the API now adds each request to a count per key, UTC day, route and
-- status, in the statement that adds it to its account's month (account_usage, 0013).
-- Rows grow with keys, routes and days, not with requests.
--
-- Each request's detail (its path, duration and cache result) goes to Workers Analytics
-- Engine instead, which keeps three months (api/src/v1/usage.ts). The paged request log,
-- GET /api-keys/{id}/requests, went with api_requests.

create table api_usage_daily (
    api_key_id  uuid        not null references api_keys (id) on delete cascade,
    day         date        not null,     -- in UTC
    method      text        not null,
    route       text        not null,     -- as documented: '/objects/{identifier}'
    status      smallint    not null,
    requests    bigint      not null check (requests > 0),
    first_at    timestamptz not null,     -- the day's first and last such request
    last_at     timestamptz not null,
    -- Its leading columns serve both readers: one key's rows, from a day on.
    primary key (api_key_id, day, method, route, status)
);

-- The log so far, as counts. A first-party key's rows are left out: its requests go to
-- Analytics Engine alone.
insert into api_usage_daily (api_key_id, day, method, route, status, requests, first_at, last_at)
select r.api_key_id, (r.requested_at at time zone 'UTC')::date, r.method, r.route, r.status,
    count(*), min(r.requested_at), max(r.requested_at)
from api_requests r
join api_keys k on k.id = r.api_key_id
where k.client is null
group by 1, 2, 3, 4, 5;

drop table api_requests;

select grant_api_writes('insert, update', 'api_usage_daily');
