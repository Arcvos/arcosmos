// The record of requests: which key called which route, when, and how it was answered.
// index.ts records each request after its response, so recording never delays an answer,
// and a failed write never fails a request.
//
// Every request to a documented data route is recorded once its key is accepted,
// including those refused afterwards (400, 404, 429). The reference pages aren't API
// calls, and the account routes (/api-keys/..., /account) are left out so that checking
// usage doesn't add to it. A request refused for its key (401) has no key to record it against.
//
// A request is recorded in up to two places:
//
// - Its detail, in Workers Analytics Engine: one data point in the REQUESTS dataset
//   (wrangler.jsonc), for every key, the website's included. Cloudflare keeps three months
//   and samples heavy traffic. It serves debugging, support and app analytics; nothing a
//   customer sees reads it.
// - For a customer's key, its counts, in the database. The request adds to its key's count
//   for the day, route and status (api_usage_daily, db/migrations/0014), which GET /account
//   and GET /api-keys/{id} read. The same statement adds it to its account's monthly total
//   (account_usage, quota.ts), so the two never disagree. A first-party key's requests serve
//   no customer and count toward no quota, so they write nothing to the database.
import type { Context } from 'hono'
import { matchedRoutes } from 'hono/route'
import { databaseUnavailable, type Sql } from '../db.ts'
import { CACHE_HEADER } from './cache.ts'
import type { V1Env } from './router.ts'

export interface UsageBindings {
  /** Where every request's detail is recorded (wrangler.jsonc). Optional, so that its absence is handled. */
  REQUESTS?: AnalyticsEngineDataset
}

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
  /** What made the request on the caller's behalf, as `mcp:get_object` (markVia), else null. */
  via: string | null
}

/** Paths are cut to this length, so a very long query can't bloat the record. */
const MAX_PATH = 2000

/** What made each request on its caller's behalf, keyed by the request itself (markVia). */
const vias = new WeakMap<Request, string>()

/**
 * Marks a request the API makes to itself for a caller, as the MCP endpoint's tools do
 * (`mcp:get_object`), so the requests dataset can tell it from the caller's own (blob7).
 * Kept beside the request rather than in a header, so no client can claim it.
 */
export function markVia(request: Request, via: string): Request {
  vias.set(request, via)
  return request
}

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
    via: vias.get(c.req.raw) ?? null,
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
 * Adds a customer's request to its key's count for the day, route and status and, when the
 * request counts toward a quota, to its account's month: one statement, so the two never
 * disagree. Failures are logged, not thrown: the response has gone.
 */
export async function saveUsage(sql: Sql, record: RequestRecord, usage: UsageIncrement | null): Promise<void> {
  const count = {
    api_key_id: record.api_key_id,
    // The UTC day, as text, so the database session's time zone can't shift it.
    day: record.requested_at.toISOString().slice(0, 10),
    method: record.method,
    route: record.route,
    status: record.status,
    requests: 1,
    first_at: record.requested_at,
    last_at: record.requested_at,
  }
  // A new fragment for each statement that uses it.
  const counted = () => sql`
    insert into api_usage_daily ${sql(count)}
    on conflict (api_key_id, day, method, route, status) do update set
      requests = api_usage_daily.requests + 1,
      first_at = least(api_usage_daily.first_at, excluded.first_at),
      last_at = greatest(api_usage_daily.last_at, excluded.last_at)`
  try {
    if (usage) {
      await sql`
        with counted as (${counted()})
        insert into account_usage ${sql(usage)}
        on conflict (account_id, period) do update set requests = account_usage.requests + excluded.requests`
    } else {
      await counted()
    }
  } catch (err) {
    // An unreachable database was already reported by the request that needed it.
    if (!databaseUnavailable(err)) console.error('could not record the request', err)
  }
}

/**
 * Writes a request's detail to Analytics Engine as one data point. Its columns are
 * positional, so this is their layout; add new ones at the end.
 *
 * - index1: the key's id. Analytics Engine samples each index on its own, so the website's
 *   heavy traffic is sampled without thinning a small customer's.
 * - blob1: the method (`GET`); blob2: the route (`/objects/{identifier}`); blob3: the path
 *   with its query, at most MAX_PATH characters; blob4: the response cache's answer
 *   (X-Cache, `HIT` or `MISS`), empty when the cache wasn't consulted (cache.ts); blob5: the
 *   app a first-party key names (X-Arcosmos-App), else empty; blob6: the key's account,
 *   empty for a first-party key; blob7: what made the request on the caller's behalf
 *   (markVia), as `mcp:get_object` for an MCP tool, else empty.
 * - double1: the status; double2: the duration in milliseconds.
 *
 * Analytics Engine stamps `timestamp` itself, as the point is written: after the response.
 * Its limits (16 KB of blobs, a 96-byte index) are far above what a record holds.
 *
 * writeDataPoint returns at once and sends the point in the background, so there is
 * nothing to wait for. A missing binding or a throw is logged, never thrown.
 */
export function writeRequest(
  dataset: AnalyticsEngineDataset | undefined, record: RequestRecord, cache: string | null, account: string | null,
): void {
  try {
    if (!dataset) throw new Error('the REQUESTS dataset is not bound')
    dataset.writeDataPoint({
      indexes: [record.api_key_id],
      blobs: [record.method, record.route, record.path, cache ?? '', record.client_app ?? '', account ?? '', record.via ?? ''],
      doubles: [record.status, record.duration_ms],
    })
  } catch (err) {
    console.error('could not record the request', err)
  }
}

/**
 * Records a finished request: its detail in Analytics Engine, and for a customer's key its
 * counts in the database. `db` is called only for the latter; null when there is no
 * database. Returns the write to wait for, if any.
 */
export function recordRequest(
  c: Context<V1Env>, record: RequestRecord, usage: UsageIncrement | null, db: (() => Sql) | null,
): Promise<void> | null {
  const key = c.var.apiKey
  writeRequest(c.env.REQUESTS, record, c.res.headers.get(CACHE_HEADER), key?.account?.id ?? null)
  if (key?.client) return null
  return db ? saveUsage(db(), record, usage) : null
}
