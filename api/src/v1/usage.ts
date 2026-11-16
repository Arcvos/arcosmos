// The record of requests: which key called which route, when, and how it was answered
// (api_requests, db/migrations/0009). index.ts records each request after its response,
// so recording never delays an answer, and a failed write never fails a request.
//
// Only requests made with a key to documented data routes are recorded. The reference
// pages aren't API calls, and the key routes (/api-keys/...) are left out so that checking
// a key's usage doesn't add to it. Anonymous requests aren't recorded: that would be a
// database write per request, and Workers observability already counts traffic.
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
}

/** Paths are cut to this length, so a very long query can't bloat the log. */
const MAX_PATH = 2000

/** Whether a documented route manages keys rather than reading data. */
export function isKeyRoute(route: string): boolean {
  return route === '/api-keys' || route.startsWith('/api-keys/')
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
  // The route that answered: the last match registered for a method. Middleware is
  // registered for every method (ALL), and an unknown path matches only middleware.
  const handler = matchedRoutes(c).findLast((r) => r.method !== 'ALL')
  if (!handler?.path.startsWith(base)) return null
  const route = handler.path.slice(base.length).replace(/:(\w+)/g, '{$1}')
  const method = handler.method.toUpperCase()
  if (!documented.has(`${method} ${route}`) || isKeyRoute(route)) return null

  const url = new URL(c.req.url)
  return {
    api_key_id: key.id,
    requested_at: new Date(started),
    method,
    route,
    path: (url.pathname.slice(base.length) + url.search).slice(0, MAX_PATH),
    status: c.res.status,
    duration_ms: Math.max(0, Date.now() - started),
  }
}

/** Writes a request record. Failures are logged, not thrown: the response has gone. */
export async function saveRequest(sql: Sql, record: RequestRecord): Promise<void> {
  try {
    await sql`insert into api_requests ${sql(record)}`
  } catch (err) {
    // An unreachable database was already reported by the request that needed it.
    if (!databaseUnavailable(err)) console.error('could not record the request', err)
  }
}
