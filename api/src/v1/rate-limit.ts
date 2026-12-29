// Burst rate limits, on Cloudflare's Workers Rate Limiting bindings (wrangler.jsonc).
//
// - An account's keys share one limit, set by the account's plan (its rate tier,
//   db/migrations/0013): RL_FREE, RL_STARTER, RL_PRO or RL_TEAM, by account id. A second
//   key doesn't double an account's rate.
// - RL_VISITOR limits each visitor of a first-party client (first-party.ts), by the
//   client's key and the visitor's address. Without a visitor header the client's key
//   is the bucket. It is high (600 per 10 s), because a classroom shares one address.
// - RL_GAIA limits the same visitors' requests that read the Gaia tiles (gaiaAdmission,
//   below), 300 a minute.
// - RL_UNCACHED limits the same visitors' requests that reach the database: data requests
//   the response cache doesn't answer (uncachedAdmission, below), 300 a minute.
//   Sign-in has a binding of its own (RL_SIGN_IN, auth.ts).
// - RL_BAD_KEYS counts keys that don't work, by the caller's address, before any of these: 30
//   a minute (key-guard.ts).
//
// The bindings count per Cloudflare location, approximately, and only over 10 or 60
// seconds. They stop bursts; monthly quotas (quota.ts) account for usage. They report only
// whether a request is allowed, so a 429 can say when to retry but not how much is left.
//
// The middleware here runs after authentication, so every request it sees has a key.
import type { Context, MiddlewareHandler } from 'hono'
import { ApiError } from './envelope.ts'
import type { V1Env } from './router.ts'

/** What the middleware needs of a rate limiter. The bindings satisfy it, and tests pass fakes. */
export interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface RateLimitBindings {
  RL_FREE: Limiter
  RL_STARTER: Limiter
  RL_PRO: Limiter
  RL_TEAM: Limiter
  RL_VISITOR: Limiter
  RL_GAIA: Limiter
  RL_UNCACHED: Limiter
  RL_BAD_KEYS: Limiter
}

/** A plan's burst limit (plans.rate_tier). */
export type RateTier = 'free' | 'starter' | 'pro' | 'team'

/** The window every binding counts over, in seconds (`simple.period` in wrangler.jsonc). */
export const RATE_WINDOW_SECONDS = 10

/**
 * Each tier's binding, and its limit per window as wrangler.jsonc sets it. The limits are
 * repeated here for the reference and GET /account, so change both together.
 */
export const RATE_TIERS: Record<RateTier, { binding: keyof RateLimitBindings; limit: number }> = {
  free: { binding: 'RL_FREE', limit: 10 },
  starter: { binding: 'RL_STARTER', limit: 50 },
  pro: { binding: 'RL_PRO', limit: 200 },
  team: { binding: 'RL_TEAM', limit: 500 },
}

/** A first-party client's visitor, as RL_VISITOR and RL_GAIA count them. */
const visitorBucket = (key: { id: string; visitor: string | null }) =>
  key.visitor ? `${key.id}:${key.visitor}` : key.id

/** RL_GAIA's limit and window, as wrangler.jsonc sets them. */
export const GAIA_READS = { limit: 300, windowSeconds: 60 }

/**
 * The check before a request reads the Gaia tiles (gaia-sources.ts). It runs once, at the
 * request's first read, and counts only a first-party client's visitors, on RL_GAIA.
 *
 * Those visitors have no quota. A Gaia source nobody has asked for misses every cache, and
 * its row group costs 150 to 290 ms of CPU to read. So a script walking source ids through
 * the site is the most costly traffic the API can be sent. A customer's requests are
 * already bounded by their plan's quota.
 */
export function gaiaAdmission(c: Context<V1Env>): () => Promise<void> {
  let admitted: Promise<void> | null = null
  return () => admitted ??= (async () => {
    const key = c.var.apiKey
    if (!key?.client) return
    const { success } = await c.env.RL_GAIA.limit({ key: visitorBucket(key) })
    if (!success) {
      throw new ApiError(429, 'rate_limited',
        `Too many Gaia sources looked up in a short time. Wait ${GAIA_READS.windowSeconds} seconds, then try again more slowly.`,
        undefined, { 'Retry-After': String(GAIA_READS.windowSeconds) })
    }
  })()
}

/** RL_UNCACHED's limit and window, as wrangler.jsonc sets them. */
export const UNCACHED_REQUESTS = { limit: 300, windowSeconds: 60 }

/**
 * Middleware that counts a first-party client's visitors' data requests that reach the
 * database, on RL_UNCACHED. Mounted after the response cache (index.ts), so it sees only
 * what the cache didn't answer: a miss, a POST, and everything in the minutes after a data
 * change, when nothing is cached. `isData` says whether a request's route is a data route.
 *
 * RL_VISITOR's 600 per 10 s is set for a classroom behind one address, and a cached answer
 * costs the database nothing. But a script walking uncached pages through the site at that
 * rate would ask more of the database than it has, and the site has no quota. A customer's
 * requests are already bounded by their plan.
 */
export function uncachedAdmission(isData: (c: Context<V1Env>) => boolean): MiddlewareHandler<V1Env> {
  return async (c, next) => {
    const key = c.var.apiKey
    if (key?.client && isData(c)) {
      const { success } = await c.env.RL_UNCACHED.limit({ key: visitorBucket(key) })
      if (!success) {
        throw new ApiError(429, 'rate_limited',
          `Too many requests that needed the database in a short time. Wait ${UNCACHED_REQUESTS.windowSeconds} seconds, then try again more slowly.`,
          undefined, { 'Retry-After': String(UNCACHED_REQUESTS.windowSeconds) })
      }
    }
    await next()
  }
}

export const rateLimit: MiddlewareHandler<V1Env> = async (c, next) => {
  const key = c.var.apiKey
  if (key) {
    const { success } = key.client
      ? await c.env.RL_VISITOR.limit({ key: visitorBucket(key) })
      : key.account
        ? await c.env[RATE_TIERS[key.account.rate_tier].binding].limit({ key: key.account.id })
        // Every key but a first-party one has an account (a check constraint); this is only a guard.
        : await c.env.RL_FREE.limit({ key: key.id })
    if (!success) {
      throw new ApiError(429, 'rate_limited',
        `Too many requests in a short time. Wait ${RATE_WINDOW_SECONDS} seconds, then try again more slowly.`,
        undefined, { 'Retry-After': String(RATE_WINDOW_SECONDS) })
    }
  }
  await next()
}
