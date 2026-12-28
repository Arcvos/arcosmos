// What every /api/v1 router shares: its environment, and how a request that fails
// validation is answered. A resource module builds its routes on createRouter() and
// index.ts mounts it; mounting copies the routes' OpenAPI definitions into the document.
import { OpenAPIHono, createRoute, z, type RouteConfig } from '@hono/zod-openapi'
import type { MiddlewareHandler } from 'hono'
import type { AuthBindings } from '../auth.ts'
import type { BillingBindings } from '../billing/stripe.ts'
import type { DatabaseBindings, Sql } from '../db.ts'
import type { CacheBindings } from './cache.ts'
import type { RequestKey } from './keys.ts'
import type { RateLimitBindings } from './rate-limit.ts'
import type { Resolution } from './schemas.ts'
import type { Viewer } from './session.ts'
import type { UsageBindings } from './usage.ts'

/**
 * Rejects query parameters a route doesn't declare, so a typo (`distnce_max`) is a 400
 * rather than a silently unfiltered result. It runs as route middleware, ahead of
 * validation, so query schemas stay ordinary objects and RPC clients aren't made to pass
 * an empty `query` to routes that take none.
 */
function rejectUnknownQuery(declared: string[]): MiddlewareHandler<V1Env> {
  const allowed = new Set(declared)
  return async (c, next) => {
    const unknown = Object.keys(c.req.queries()).filter((name) => !allowed.has(name))
    if (unknown.length > 0) {
      const issues = unknown.map((name) => ({ path: name, message: `There is no query parameter "${name}".` }))
      const known = declared.length ? ` This route takes: ${declared.join(', ')}.` : ' This route takes none.'
      return c.json({
        error: {
          code: 'invalid_request' as const,
          message: `Unknown query parameter${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}.${known}`,
          details: { target: 'query', issues },
        },
      }, 400)
    }
    await next()
  }
}

const CURSOR_MESSAGE = 'cursor must be a previous page\'s next_cursor; leave it out for the first page.'

/**
 * The `cursor` query parameter of a paged route. Blank is a 400, not the first page: a
 * client passing a null next_cursor as "" would otherwise fetch the first page forever.
 */
export function cursorParam(description = 'The previous page\'s `metadata.page.next_cursor`, to get the next page. '
  + 'Leave it out for the first page.') {
  return z.string().min(1, CURSOR_MESSAGE).max(1000, CURSOR_MESSAGE).optional().openapi({ description })
}

/**
 * The `has_planets` filter. Only `true` is accepted: leaving it out already means every
 * star, and `false` would read as "stars without planets" to some clients and as "no
 * filter" to others.
 */
export function hasPlanetsParam(description: string) {
  return z.enum(['true'], { error: 'has_planets takes only true; leave it out to include every star.' })
    .optional().openapi({ description })
}

/**
 * createRoute, with unknown query parameters rejected. Every /api/v1 route is declared with
 * it. `middleware` runs after that check and before validation, as for a check on who may
 * call the route at all.
 */
export function apiRoute<P extends string, R extends Omit<RouteConfig, 'path' | 'middleware'> & { path: P }>(
  config: R, ...middleware: MiddlewareHandler<V1Env>[]
) {
  const query = config.request?.query
  const declared = query && 'shape' in query ? Object.keys(query.shape as object) : []
  return createRoute({ ...config, middleware: [rejectUnknownQuery(declared), ...middleware] })
}

export type V1Env = {
  Bindings: DatabaseBindings & RateLimitBindings & AuthBindings & UsageBindings & CacheBindings & BillingBindings & {
    /** The bucket holding the Gaia tiles (gaia-sources.ts). Tests may bind none. */
    CATALOGS?: R2Bucket
  }
  Variables: {
    /** The request's client for catalog reads, which Hyperdrive may cache (index.ts sets it). */
    db: () => Sql
    /** The request's client for keys and usage, never cached (db.ts). */
    dbFresh: () => Sql
    /**
     * The API key the request was made with (keys.ts authenticates it). Null only on the
     * routes that need no key: the reference page and the OpenAPI document.
     */
    apiKey: RequestKey | null
    /**
     * The signed-in person a first-party request is made for, once a route has checked
     * their session (session.ts). Unset otherwise.
     */
    viewer: Viewer | undefined
    /** What the request costs against the monthly quota, when not 1 (quota.ts). Set by its route. */
    requestCost: number | undefined
  }
}

export function createRouter() {
  return new OpenAPIHono<V1Env>({
    // Validation failures use the API's error shape rather than Zod's.
    defaultHook: (result, c) => {
      if (result.success) return
      const issues = result.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }))
      return c.json({
        error: {
          code: 'invalid_request' as const,
          message: issues.map((i) => i.message).join(' '),
          details: { target: result.target, issues },
        },
      }, 400)
    },
  })
}

/** The catalog an identifier was matched in, for `metadata.catalogs`. */
export function resolutionCatalogs(resolution: Resolution): string[] {
  return resolution.method === 'identifier' ? [resolution.source_catalog] : []
}
