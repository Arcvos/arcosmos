// Burst rate limits, on Cloudflare's Workers Rate Limiting bindings (wrangler.jsonc).
//
// - An account's keys share one limit, set by the account's plan (its rate tier,
//   db/migrations/0013): RL_FREE, RL_STARTER, RL_PRO or RL_TEAM, by account id. A second
//   key doesn't double an account's rate.
// - RL_VISITOR limits each visitor of a first-party client (first-party.ts), by the
//   client's key and the visitor's address. Without a visitor header the client's key
//   is the bucket. It is high (600 per 10 s), because a classroom shares one address.
//   Sign-in has a binding of its own (RL_SIGN_IN, auth.ts).
//
// The bindings count per Cloudflare location, approximately, and only over 10 or 60
// seconds. They stop bursts; monthly quotas (quota.ts) account for usage. They report only
// whether a request is allowed, so a 429 can say when to retry but not how much is left.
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
  RL_FREE: Limiter
  RL_STARTER: Limiter
  RL_PRO: Limiter
  RL_TEAM: Limiter
  RL_VISITOR: Limiter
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

export const rateLimit: MiddlewareHandler<V1Env> = async (c, next) => {
  const key = c.var.apiKey
  if (key) {
    const { success } = key.client
      ? await c.env.RL_VISITOR.limit({ key: key.visitor ? `${key.id}:${key.visitor}` : key.id })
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
