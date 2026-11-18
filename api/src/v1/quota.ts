// Monthly quotas: how many requests an account's keys may make in a month, set by the
// account's plan (db/migrations/0013). Months are calendar months in UTC (period.ts).
//
// The key lookup (key-lookup.ts) reads the plan's quota and the month's count with the key,
// so checking the quota needs no query of its own. Once the count has reached the quota, a
// request is refused with 429 quota_exceeded. One that starts below it completes, so the
// count can pass the quota by what was in flight. The count goes up after the response,
// with the request log (index.ts, usage.ts), by the request's cost.
//
// - **What counts:** the requests the log records (documented data routes), except those
//   answered 429 or 5xx. The account routes (/account, /api-keys) are neither counted nor
//   refused, so an account over its quota can still see its usage and manage its keys.
// - **Cost:** one per request, except a batch resolve: one per IDENTIFIERS_PER_REQUEST
//   identifiers, rounded up. Every other call has a capped cost already (page sizes, cone
//   radii), so one call is one request.
// - **First-party keys** belong to no account and have no quota.
//
// A metered response says where the account stands: X-Quota-Limit, X-Quota-Remaining (after
// this request, approximate while other requests are in flight) and X-Quota-Reset.
import type { Context, MiddlewareHandler } from 'hono'
import { ApiError } from './envelope.ts'
import { ACCOUNT_PAGE } from './keys.ts'
import { periodEnd } from './period.ts'
import type { V1Env } from './router.ts'

export const QUOTA_LIMIT_HEADER = 'X-Quota-Limit'
export const QUOTA_REMAINING_HEADER = 'X-Quota-Remaining'
export const QUOTA_RESET_HEADER = 'X-Quota-Reset'
export const QUOTA_HEADERS = [QUOTA_LIMIT_HEADER, QUOTA_REMAINING_HEADER, QUOTA_RESET_HEADER]

/** How many identifiers of a batch resolve count as one request. */
export const IDENTIFIERS_PER_REQUEST = 10

/** What a batch resolve of `count` identifiers costs. */
export function batchCost(count: number): number {
  return Math.max(1, Math.ceil(count / IDENTIFIERS_PER_REQUEST))
}

/** Whether a request answered with `status` counts toward the quota: not 429, not 5xx. */
export function countsToward(status: number): boolean {
  return status !== 429 && status < 500
}

/** What a request costs: what its route set (`requestCost`), or 1. */
export function requestCost(c: Context<V1Env>): number {
  return c.get('requestCost') ?? 1
}

const count = new Intl.NumberFormat('en-US')
const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

/**
 * Middleware that refuses a metered request once the account's quota is used up, and puts
 * the quota headers on every metered response. `metered` says whether a request's route
 * is counted (index.ts knows the documented routes).
 */
export function quota(metered: (c: Context<V1Env>) => boolean): MiddlewareHandler<V1Env> {
  return async (c, next) => {
    const account = c.var.apiKey?.account
    if (!account || !metered(c)) return next()

    const now = new Date()
    const reset = periodEnd(now)
    const headers = (remaining: number) => ({
      [QUOTA_LIMIT_HEADER]: String(account.monthly_requests),
      [QUOTA_REMAINING_HEADER]: String(Math.max(0, remaining)),
      [QUOTA_RESET_HEADER]: reset.toISOString(),
    })

    if (account.used >= account.monthly_requests) {
      throw new ApiError(429, 'quota_exceeded',
        `This account has used the ${count.format(account.monthly_requests)} requests its ${account.plan_name} plan `
        + `allows this month. The quota resets on ${day.format(reset)} (UTC). See your usage at ${ACCOUNT_PAGE}.`,
        { plan: account.plan, limit: account.monthly_requests, used: account.used, resets_at: reset.toISOString() },
        { ...headers(0), 'Retry-After': String(Math.ceil((reset.getTime() - now.getTime()) / 1000)) })
    }

    await next()
    const cost = countsToward(c.res.status) ? requestCost(c) : 0
    for (const [name, value] of Object.entries(headers(account.monthly_requests - account.used - cost))) {
      c.res.headers.set(name, value)
    }
  }
}
