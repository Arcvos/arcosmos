// Burst rate limits, on Cloudflare's Workers Rate Limiting bindings (wrangler.jsonc).
//
// - RL_KEY limits an ordinary key, by its id.
// - RL_VISITOR limits each visitor of a first-party client (first-party.ts), by the
//   client's key and the visitor's address. Without a visitor header the client's key
//   is the bucket.
//
// The bindings count per Cloudflare location, approximately, and only over 10 or 60
// seconds. They stop bursts; they don't account for usage. They report only whether a
// request is allowed, so a 429 can say when to retry but not how much is left.
//
// Runs after authentication, so every request it sees has a key.
import type { MiddlewareHandler } from 'hono'
import { ApiError } from './envelope.ts'
import type { V1Env } from './router.ts'

/** What the middleware needs of a rate limiter. The bindings satisfy it, and tests pass fakes. */
export interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface RateLimitBindings {
  RL_KEY: Limiter
  RL_VISITOR: Limiter
}

/** The window both bindings count over, in seconds (`simple.period` in wrangler.jsonc). */
export const RATE_WINDOW_SECONDS = 10

/** RL_KEY's limit per window (`simple.limit` in wrangler.jsonc), as the reference states it. */
export const KEY_RATE_LIMIT = 100

export const rateLimit: MiddlewareHandler<V1Env> = async (c, next) => {
  const key = c.var.apiKey
  if (key) {
    const { success } = key.client
      ? await c.env.RL_VISITOR.limit({ key: key.visitor ? `${key.id}:${key.visitor}` : key.id })
      : await c.env.RL_KEY.limit({ key: key.id })
    if (!success) {
      throw new ApiError(429, 'rate_limited',
        `Too many requests in a short time. Wait ${RATE_WINDOW_SECONDS} seconds, then try again more slowly.`,
        undefined, { 'Retry-After': String(RATE_WINDOW_SECONDS) })
    }
  }
  await next()
}
