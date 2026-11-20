// The record of requests: which key called which route, when, and how it was answered.
// index.ts records each request after its response, so recording never delays an answer,
// and a failed write never fails a request.
//
// Every request to a documented data route is recorded once its key is accepted,
// including those refused afterwards (400, 404, 429). The reference pages aren't API
// calls, and the account routes (/api-keys/..., /account) are left out so that checking
// usage doesn't add to it. A request refused for its key (401) has no key to record it against.
//
// Where it goes depends on the key:
//
// - A customer's key: a row in api_requests (db/migrations/0009). The same write adds a
//   counted request to its account's monthly total (account_usage, quota.ts), so the log
//   and the count never disagree.
// - A first-party key (api_keys.client, first-party.ts): a data point in Workers Analytics
//   Engine, the APP_REQUESTS dataset (wrangler.jsonc), and nothing in the database. These
//   requests serve no customer and count toward no quota, and the website makes most of them.
import type { Context } from 'hono'
import { matchedRoutes } from 'hono/route'
import { databaseUnavailable, type Sql } from '../db.ts'
import { CACHE_HEADER } from './cache.ts'
import type { V1Env } from './router.ts'

export interface UsageBindings {
  /** Where first-party requests are recorded (wrangler.jsonc). Optional, so that its absence is handled. */
  APP_REQUESTS?: AnalyticsEngineDataset
}

export interface RequestRecord {
  api_key_id: string
  requested_at: Date
  method: string
  route: string
  path: string
  status: number
  duration_ms: number
  /**
   * For a first-party key: the app that made the request (first-party.ts). Those requests
   * go to Analytics Engine, so the rows api_requests gets now hold null.
   */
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

/** The index of a first-party request that names no app. App labels start with a letter, so it can't be one. */
export const NO_APP = '(none)'

/**
 * Writes a first-party request to Analytics Engine as one data point. Its columns are
 * positional, so this is their layout; add new ones at the end.
 *
 * - index1: the app (X-Arcosmos-App, such as `lookup`), or NO_APP. The sampling key.
 * - blob1: the method (`GET`); blob2: the route (`/objects/{identifier}`); blob3: the path
 *   with its query, at most MAX_PATH characters; blob4: the response cache's answer
 *   (X-Cache, `HIT` or `MISS`), empty when the cache wasn't consulted (cache.ts).
 * - double1: the status; double2: the duration in milliseconds.
 *
 * Analytics Engine stamps `timestamp` itself, as the point is written: after the response.
 * Its limits (16 KB of blobs, a 96-byte index) are far above what a record holds.
 *
 * writeDataPoint returns at once and sends the point in the background, so there is
 * nothing to wait for. A missing binding or a throw is logged, never thrown.
 */
export function writeAppRequest(dataset: AnalyticsEngineDataset | undefined, record: RequestRecord, cache: string | null): void {
  try {
    if (!dataset) throw new Error('the APP_REQUESTS dataset is not bound')
    dataset.writeDataPoint({
      indexes: [record.client_app ?? NO_APP],
      blobs: [record.method, record.route, record.path, cache ?? ''],
      doubles: [record.status, record.duration_ms],
    })
  } catch (err) {
    console.error('could not record the request', err)
  }
}

/**
 * Records a finished request where its key's requests go: a first-party key's in Analytics
 * Engine, with no database write, any other's in api_requests with its usage. `db` is
 * called only for the latter; null when there is no database. Returns the write to wait
 * for, if any.
 */
export function recordRequest(
  c: Context<V1Env>, record: RequestRecord, usage: UsageIncrement | null, db: (() => Sql) | null,
): Promise<void> | null {
  if (c.var.apiKey?.client) {
    writeAppRequest(c.env.APP_REQUESTS, record, c.res.headers.get(CACHE_HEADER))
    return null
  }
  return db ? saveRequest(db(), record, usage) : null
}
