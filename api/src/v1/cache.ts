// The response cache: repeated GET reads of catalog data are answered from the Workers
// Cache API (caches.default) instead of PostgreSQL. It is only an optimization: whenever
// it can't be read or written, the request is answered as if it weren't there.
//
// - **Where it sits.** After authentication, rate limits and quotas (index.ts), so every
//   request is still checked, counted and recorded as before. A hit only skips the
//   handler's database work.
// - **What is cached.** A 200 answer to a GET on a documented data route (the routes
//   usage.ts meters): never the account routes, a POST or an error. No data route's body
//   depends on who calls it.
// - **What is stored.** The body and its Content-Type only. Everything set per request
//   (CORS, the quota headers) is set on a hit too, by the middleware that sets it.
// - **The key** is the request's origin, path and query, with parameters sorted, under a
//   version: the Worker's deployed version (CF_VERSION_METADATA) and when served data last
//   changed. It holds nothing about the caller.
// - **Freshness.** Entries live TTL_SECONDS, but a new version moves every request to new
//   keys: each deploy, migration, and change an ingest run or identity sync publishes, even
//   one that then stops before finishing. The Cache API has no global purge, so the version
//   is what retires entries.
//
// The cache is per Cloudflare location, and works only for a Worker on a Custom Domain
// (api.arcosmos.space), not on workers.dev. X-Cache says HIT or MISS when it was consulted.
import type { Context, MiddlewareHandler } from 'hono'
import { databaseUnavailable } from '../db.ts'
import { ApiError } from './envelope.ts'
import type { V1Env } from './router.ts'

export interface CacheBindings {
  /** The deployed version of this Worker (version_metadata in wrangler.jsonc). */
  CF_VERSION_METADATA?: WorkerVersionMetadata
}

export const CACHE_HEADER = 'X-Cache'

/** How long an entry lives: the short end of AGENTS.md's rolling 7 to 30 days. */
export const TTL_SECONDS = 7 * 24 * 60 * 60

/** How long an isolate keeps the data version it read before reading it again. */
const RECHECK_MS = 60_000

/**
 * How long after a change nothing is cached. Catalog reads go through Hyperdrive's query
 * cache, which can answer from before the change for about 75 s (60 s, then 15 s stale
 * while revalidating). An entry cached under the new version in that time would hold old
 * data for a week.
 */
export const SETTLE_MS = 5 * 60_000

let latest: { changedAt: number; checkedAt: number } | undefined

/** The data's part of the version, from when it last changed, or null while that change settles. */
export function dataVersion(changedAt: number, now: number): string | null {
  return now - changedAt < SETTLE_MS ? null : String(changedAt)
}

/**
 * The cache key for a request: its origin and path under the version, and its query with
 * parameters sorted by name (the values of a repeated name keep their order), so
 * equivalent requests share an entry.
 */
export function cacheKey(url: string, version: string): string {
  const { origin, pathname, searchParams } = new URL(url)
  const sorted = [...searchParams].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const query = new URLSearchParams(sorted).toString()
  return `${origin}/_cache/${encodeURIComponent(version)}${pathname}${query ? `?${query}` : ''}`
}

/** When served data last changed, in epoch ms, as an isolate last read it. Throws if it can't be read. */
async function changedAt(c: Context<V1Env>, now: number): Promise<number> {
  if (!latest || now - latest.checkedAt >= RECHECK_MS) {
    // The newest ingest run that may have changed something (a catalog release, the SIMBAD
    // delta, identity sync with the nearby-star links and sky index) or migration. A
    // skipped run found nothing new. One still running has finished_at once it has published
    // something (releases.publishing), so a run killed after that still counts. Through the
    // cached client, so Hyperdrive answers it.
    const [row] = await c.var.db()<{ changed_at: number | null }[]>`
      select floor(extract(epoch from greatest(
        (select max(finished_at) from ingestion_runs where status <> 'skipped'),
        (select max(applied_at) from schema_migrations)
      )) * 1000)::float8 as changed_at`
    latest = { changedAt: row?.changed_at ?? 0, checkedAt: now }
  }
  return latest.changedAt
}

/** The request's cache version, or null when the cache isn't to be used. */
async function requestVersion(c: Context<V1Env>): Promise<string | null> {
  const now = Date.now()
  try {
    const data = dataVersion(await changedAt(c, now), now)
    return data && `${c.env.CF_VERSION_METADATA?.id ?? 'local'}.${data}`
  } catch (err) {
    // No database (ApiError) or none reachable: the handler reports it, if it needs one.
    if (!(err instanceof ApiError) && !databaseUnavailable(err)) console.error('response cache: no data version', err)
    return null
  }
}

/**
 * Middleware that answers a cacheable request from the cache, or caches its answer.
 * `cacheable` says whether a request's route may be cached (index.ts knows the routes).
 */
export function responseCache(cacheable: (c: Context<V1Env>) => boolean): MiddlewareHandler<V1Env> {
  return async (c, next) => {
    if (c.req.method !== 'GET' || !cacheable(c)) return next()
    const version = await requestVersion(c)
    if (!version) return next()

    const key = cacheKey(c.req.url, version)
    try {
      const hit = await caches.default.match(key)
      if (hit?.status === 200) {
        return new Response(hit.body, {
          headers: { 'Content-Type': hit.headers.get('Content-Type') ?? 'application/json', [CACHE_HEADER]: 'HIT' },
        })
      }
    } catch (err) {
      console.error('response cache: read failed', err)
    }

    await next()
    c.res.headers.set(CACHE_HEADER, 'MISS')
    if (c.res.status !== 200) return
    try {
      const copy = c.res.clone()
      const entry = new Response(copy.body, {
        headers: {
          'Content-Type': copy.headers.get('Content-Type') ?? 'application/json',
          'Cache-Control': `max-age=${TTL_SECONDS}`,
        },
      })
      c.executionCtx.waitUntil(caches.default.put(key, entry).catch((err) => {
        console.error('response cache: write failed', err)
      }))
    } catch (err) {
      console.error('response cache: write failed', err)
    }
  }
}
