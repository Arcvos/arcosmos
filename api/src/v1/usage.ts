// The record of requests: which key called which route, when, and how it was answered
// (api_requests, db/migrations/0009). index.ts records each request after its response,
// so recording never delays an answer, and a failed write never fails a request.
//
// Every request to a documented data route is recorded once its key is accepted,
// including those refused afterwards (400, 404, 429). The reference pages aren't API
// calls, and the account routes (/api-keys/..., /account) are left out so that checking
// usage doesn't add to it. A request refused for its key (401) has no key to record it against.
//
// The same write adds a counted request to its account's monthly total (account_usage,
// quota.ts), so the log and the count never disagree.
import type { Context } from 'hono'
import { matchedRoutes } from 'hono/route'
import { databaseUnavailable, type Sql } from '../db.ts'
import type { V1Env } from './router.ts'

export interface RequestRecord {
  api_key_id: string
  requested_at: Date
  method: string
  route: string
  path: string
  status: number
  duration_ms: number
  /** For a first-party key: the app that made the request (first-party.ts). */
  client_app: string | null
}

/** Paths are cut to this length, so a very long query can't bloat the log. */
const MAX_PATH = 2000

/** Whether a documented route manages an account or its keys rather than reading data. */
export function isAccountRoute(route: string): boolean {
  return route === '/account' || route === '/api-keys' || route.startsWith('/api-keys/')
}

/**
 * The documented data route a request is for, as `{ method: 'GET', route: '/catalogs/{id}' }`,
 * or null for an account route, an undocumented one or no route at all: the requests that
 * are recorded and counted toward quotas (quota.ts). Known before the handler runs.
 *
 * @param base Where the API is mounted (`/api/v1`).
 * @param documented The documented routes, as `GET /objects/{identifier}`.
 */
export function meteredRoute(c: Context<V1Env>, base: string, documented: Set<string>): { method: string; route: string } | null {
  // The route that answers: the last match registered for a method. Middleware is
  // registered for every method (ALL), and an unknown path matches only middleware.
  const handler = matchedRoutes(c).findLast((r) => r.method !== 'ALL')
  if (!handler?.path.startsWith(base)) return null
  const route = handler.path.slice(base.length).replace(/:(\w+)/g, '{$1}')
  const method = handler.method.toUpperCase()
  if (!documented.has(`${method} ${route}`) || isAccountRoute(route)) return null
  return { method, route }
}

/**
 * What to record about a finished request, or null when it isn't recorded.
 *
 * @param base Where the API is mounted (`/api/v1`).
 * @param documented The documented routes, as `GET /objects/{identifier}`.
 * @param started When the request arrived, from Date.now().
 */
export function requestRecord(c: Context<V1Env>, base: string, documented: Set<string>, started: number): RequestRecord | null {
  const key = c.var.apiKey
  if (!key) return null
  const metered = meteredRoute(c, base, documented)
  if (!metered) return null
  const { method, route } = metered

  const url = new URL(c.req.url)
  return {
    api_key_id: key.id,
    requested_at: new Date(started),
    method,
    route,
    path: (url.pathname.slice(base.length) + url.search).slice(0, MAX_PATH),
    status: c.res.status,
    duration_ms: Math.max(0, Date.now() - started),
    client_app: key.app,
  }
}

/** A request's addition to its account's monthly count (account_usage, quota.ts). */
export interface UsageIncrement {
  account_id: string
  /** The month, as `YYYY-MM-01` (period.ts). */
  period: string
  requests: number
}

/**
 * Writes a request record and, when the request counts toward a quota, adds it to its
 * account's month: one statement, so the log and the count never disagree. Failures are
 * logged, not thrown: the response has gone.
 */
export async function saveRequest(sql: Sql, record: RequestRecord, usage: UsageIncrement | null): Promise<void> {
  try {
    if (usage) {
      await sql`
        with logged as (insert into api_requests ${sql(record)})
        insert into account_usage ${sql(usage)}
        on conflict (account_id, period) do update set requests = account_usage.requests + excluded.requests`
    } else {
      await sql`insert into api_requests ${sql(record)}`
    }
  } catch (err) {
    // An unreachable database was already reported by the request that needed it.
    if (!databaseUnavailable(err)) console.error('could not record the request', err)
  }
}
