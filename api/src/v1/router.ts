// What every /api/v1 router shares: its environment, and how a request that fails
// validation is answered. A resource module builds its routes on createRouter() and
// index.ts mounts it; mounting copies the routes' OpenAPI definitions into the document.
import { OpenAPIHono, createRoute, z, type RouteConfig } from '@hono/zod-openapi'
import type { MiddlewareHandler } from 'hono'
import type { DatabaseBindings, Sql } from '../db.ts'
import type { Resolution } from './schemas.ts'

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

/** createRoute, with unknown query parameters rejected. Every /api/v1 route is declared with it. */
export function apiRoute<P extends string, R extends Omit<RouteConfig, 'path'> & { path: P }>(config: R) {
  const query = config.request?.query
  const declared = query && 'shape' in query ? Object.keys(query.shape as object) : []
  return createRoute({ ...config, middleware: rejectUnknownQuery(declared) })
}

export type V1Env = {
  Bindings: DatabaseBindings
  Variables: {
    /** The request's database client, opened on first use (index.ts sets it). */
    db: () => Sql
    /** The API key the request was made with, or null for none (keys.ts authenticates it). */
    apiKey: { id: string } | null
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
