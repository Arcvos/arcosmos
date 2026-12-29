// GET /api/v1/account: an account, its plan and this month's quota, its keys, and what they
// were used for over the last USAGE_DAYS days.
//
// Called with one of the account's keys, it describes that key's account, so a script can
// check its own quota. Arcosmos's website calls it with its own key for someone signed in
// (session.ts). A first-party key without a session gets a 401.
//
// Usage is read from the daily counts (api_usage_daily, usage.ts), on the uncached client,
// so a request shows as soon as it is counted, after its response. Requests to this route
// and the key routes aren't counted, so looking at usage doesn't add to it.
import { AccountResponseSchema, type AccountUsage } from './account-schemas.ts'
import { ACCOUNT_PAGE } from './keys.ts'
import { periodEnd, periodOf } from './period.ts'
import { RATE_TIERS, RATE_WINDOW_SECONDS, type RateTier } from './rate-limit.ts'
import { apiRoute, createRouter } from './router.ts'
import { InvalidRequestSchema, json } from './schemas.ts'
import { ownKeyOrSignedIn, requireViewer, signedInErrors } from './session.ts'

/** The period the usage covers: today and the days before it, in UTC. */
export const USAGE_DAYS = 30

const DAY_MS = 86_400_000

const getAccountRoute = apiRoute({
  method: 'get',
  path: '/account',
  operationId: 'getAccount',
  tags: ['Account'],
  summary: 'Get the account, its quota and its usage',
  description:
    'The account the key belongs to: its plan, this month\'s quota (used and remaining), its keys, and the '
    + `requests they made over the last ${USAGE_DAYS} days (today included, in UTC), in total, by status, by day, `
    + 'by route and by key. Calling it doesn\'t count toward the quota.\n\n'
    + `See your account at [arcosmos.space](${ACCOUNT_PAGE}).`,
  responses: {
    200: json(AccountResponseSchema, 'The account, its quota and its usage.'),
    400: json(InvalidRequestSchema, 'A query parameter was given: the route takes none.'),
    ...signedInErrors,
  },
}, ownKeyOrSignedIn)

interface AccountRow {
  name: string
  created_at: Date
  plan_id: string
  plan_name: string
  monthly_requests: number
  max_active_keys: number
  rate_tier: RateTier
  active: number
  used: number
}

interface KeyUsageRow {
  id: string
  name: string | null
  prefix: string
  revoked_at: Date | null
  oauth_client_id: string | null
  requests: number
  last_request_at: Date | null
}

export const account = createRouter()
  .openapi(getAccountRoute, async (c) => {
    // ownKeyOrSignedIn has let through only an account's key or the website with a session.
    const key = c.var.apiKey!
    const { id, role } = key.client
      ? (await requireViewer(c)).account
      : { id: key.account!.id, role: null }

    const now = new Date()
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    const from = new Date(today - (USAGE_DAYS - 1) * DAY_MS)
    // The period's first and last days, as UTC dates. Passed as text, so the database
    // session's time zone can't shift them.
    const [firstDay, lastDay] = [from, new Date(today)].map((d) => d.toISOString().slice(0, 10))
    const month = periodOf(now)
    const sql = c.var.dbFresh()
    // The account's daily counts in the period, read through the primary key, (api_key_id,
    // day, ...), one key at a time. A new fragment for each query that uses it.
    const counts = () => sql`
      select u.* from api_usage_daily u
      join api_keys k on k.id = u.api_key_id
      where k.account_id = ${id} and u.day >= ${firstDay}::date`

    const [[row], [totals], byDay, byRoute, byKey] = await Promise.all([
      sql<AccountRow[]>`
        select a.name, a.created_at,
          p.id as plan_id, p.name as plan_name, p.monthly_requests::float8 as monthly_requests,
          p.max_active_keys, p.rate_tier,
          (select count(*)::int from api_keys k
           where k.account_id = a.id and k.revoked_at is null and k.oauth_client_id is null) as active,
          coalesce((select u.requests::float8 from account_usage u
                    where u.account_id = a.id and u.period = ${month}), 0) as used
        from accounts a join plans p on p.id = a.plan_id
        where a.id = ${id}`,
      sql<{ requests: number; success: number; client_error: number; server_error: number }[]>`
        select coalesce(sum(requests), 0)::int as requests,
          coalesce(sum(requests) filter (where status < 400), 0)::int as success,
          coalesce(sum(requests) filter (where status between 400 and 499), 0)::int as client_error,
          coalesce(sum(requests) filter (where status >= 500), 0)::int as server_error
        from (${counts()}) u`,
      sql<{ date: string; requests: number }[]>`
        with daily as (
          select day, sum(requests)::int as requests
          from (${counts()}) u group by 1
        ), days as (
          select generate_series(${firstDay}::date, ${lastDay}::date, interval '1 day')::date as day
        )
        select to_char(days.day, 'YYYY-MM-DD') as date, coalesce(daily.requests, 0) as requests
        from days left join daily on daily.day = days.day
        order by days.day`,
      sql<{ method: string; route: string; requests: number }[]>`
        select method, route, sum(requests)::int as requests
        from (${counts()}) u
        group by method, route
        order by requests desc, route, method`,
      sql<KeyUsageRow[]>`
        select k.id, k.name, k.prefix, k.revoked_at, k.oauth_client_id,
          coalesce(sum(u.requests), 0)::int as requests, max(u.last_at) as last_request_at
        from api_keys k
        left join api_usage_daily u on u.api_key_id = k.id and u.day >= ${firstDay}::date
        where k.account_id = ${id}
        group by k.id
        having k.revoked_at is null or count(u.api_key_id) > 0
        order by requests desc, k.created_at desc, k.id`,
    ])

    const usage: AccountUsage = {
      from: from.toISOString(),
      to: now.toISOString(),
      days: USAGE_DAYS,
      requests: totals.requests,
      by_status: { success: totals.success, client_error: totals.client_error, server_error: totals.server_error },
      by_day: byDay,
      by_route: byRoute,
      by_key: byKey.map(({ oauth_client_id, ...k }) => ({
        ...k,
        connection: oauth_client_id === null ? null : { client_id: oauth_client_id },
        revoked_at: k.revoked_at?.toISOString() ?? null,
        last_request_at: k.last_request_at?.toISOString() ?? null,
      })),
    }
    return c.json({
      data: {
        id,
        name: row.name,
        created_at: row.created_at.toISOString(),
        role,
        plan: {
          id: row.plan_id,
          name: row.plan_name,
          monthly_requests: row.monthly_requests,
          max_active_keys: row.max_active_keys,
          rate_limit: { requests: RATE_TIERS[row.rate_tier].limit, seconds: RATE_WINDOW_SECONDS },
        },
        quota: {
          period_start: month,
          resets_at: periodEnd(now).toISOString(),
          limit: row.monthly_requests,
          used: row.used,
          remaining: Math.max(0, row.monthly_requests - row.used),
        },
        keys: { active: row.active, max_active: row.max_active_keys },
        usage,
      },
      metadata: { api_version: 'v1' as const, generated_at: now.toISOString() },
    }, 200)
  })
