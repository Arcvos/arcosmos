// GET /api/v1/account: the signed-in person's account, its keys, and what they were used
// for over the last USAGE_DAYS days.
//
// Like listing keys, it is for Arcosmos's website acting for someone signed in
// (session.ts): any other key gets a 403. Quotas, and a key reading its own account's, come
// with plans (phase 3).
//
// Usage is read from api_requests, on the uncached client, so a request shows as soon as it
// is recorded (after its response: usage.ts). Requests to this route and the key routes
// aren't recorded, so looking at usage doesn't add to it.
import { AccountResponseSchema, type AccountUsage } from './account-schemas.ts'
import { MAX_ACTIVE_KEYS } from './api-keys.ts'
import { ACCOUNT_PAGE } from './keys.ts'
import { apiRoute, createRouter } from './router.ts'
import { ForbiddenSchema, json } from './schemas.ts'
import { requireViewer, signedInErrors, signedInOnly } from './session.ts'

/** The period the usage covers: today and the days before it, in UTC. */
export const USAGE_DAYS = 30

const DAY_MS = 86_400_000

const getAccountRoute = apiRoute({
  method: 'get',
  path: '/account',
  operationId: 'getAccount',
  tags: ['Account'],
  summary: 'Get the account and its usage',
  description:
    `The signed-in person's account: its keys, and the requests they made over the last ${USAGE_DAYS} days `
    + '(today included, in UTC), in total, by status, by day, by route and by key.\n\n'
    + 'Only Arcosmos\'s website, for someone signed in, may call this route; any other key gets a 403. '
    + `See your account at [arcosmos.space](${ACCOUNT_PAGE}).`,
  responses: {
    200: json(AccountResponseSchema, 'The account and its usage.'),
    403: json(ForbiddenSchema, 'The key is not Arcosmos\'s website.'),
    ...signedInErrors,
  },
}, signedInOnly)

interface KeyUsageRow {
  id: string
  name: string | null
  prefix: string
  revoked_at: Date | null
  requests: number
  last_request_at: Date | null
}

export const account = createRouter()
  .openapi(getAccountRoute, async (c) => {
    const { account } = await requireViewer(c)
    const now = new Date()
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    const from = new Date(today - (USAGE_DAYS - 1) * DAY_MS)
    // The period's first and last days, as UTC dates. Passed as text, so the database
    // session's time zone can't shift them.
    const [firstDay, lastDay] = [from, new Date(today)].map((d) => d.toISOString().slice(0, 10))
    const sql = c.var.dbFresh()
    // The account's requests in the period, read through the (api_key_id, requested_at)
    // index one key at a time. A new fragment for each query that uses it.
    const requests = () => sql`
      select r.* from api_requests r
      join api_keys k on k.id = r.api_key_id
      where k.account_id = ${account.id} and r.requested_at >= ${from}`

    const [[row], [totals], byDay, byRoute, byKey] = await Promise.all([
      sql<{ created_at: Date; active: number }[]>`
        select a.created_at,
          (select count(*)::int from api_keys k where k.account_id = a.id and k.revoked_at is null) as active
        from accounts a where a.id = ${account.id}`,
      sql<{ requests: number; success: number; client_error: number; server_error: number }[]>`
        select count(*)::int as requests,
          (count(*) filter (where status < 400))::int as success,
          (count(*) filter (where status between 400 and 499))::int as client_error,
          (count(*) filter (where status >= 500))::int as server_error
        from (${requests()}) r`,
      sql<{ date: string; requests: number }[]>`
        with daily as (
          select (requested_at at time zone 'UTC')::date as day, count(*)::int as requests
          from (${requests()}) r group by 1
        ), days as (
          select generate_series(${firstDay}::date, ${lastDay}::date, interval '1 day')::date as day
        )
        select to_char(days.day, 'YYYY-MM-DD') as date, coalesce(daily.requests, 0) as requests
        from days left join daily on daily.day = days.day
        order by days.day`,
      sql<{ method: string; route: string; requests: number }[]>`
        select method, route, count(*)::int as requests
        from (${requests()}) r
        group by method, route
        order by requests desc, route, method`,
      sql<KeyUsageRow[]>`
        select k.id, k.name, k.prefix, k.revoked_at,
          count(r.id)::int as requests, max(r.requested_at) as last_request_at
        from api_keys k
        left join api_requests r on r.api_key_id = k.id and r.requested_at >= ${from}
        where k.account_id = ${account.id}
        group by k.id
        having k.revoked_at is null or count(r.id) > 0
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
      by_key: byKey.map((k) => ({
        ...k,
        revoked_at: k.revoked_at?.toISOString() ?? null,
        last_request_at: k.last_request_at?.toISOString() ?? null,
      })),
    }
    return c.json({
      data: {
        id: account.id,
        name: account.name,
        created_at: row.created_at.toISOString(),
        role: account.role,
        keys: { active: row.active, max_active: MAX_ACTIVE_KEYS },
        usage,
      },
      metadata: { api_version: 'v1' as const, generated_at: now.toISOString() },
    }, 200)
  })
