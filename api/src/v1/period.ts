// Quota months: calendar months in UTC (account_usage.period, db/migrations/0013). Billing
// will bring each account its own anchor day; until then every account's month is the
// calendar's.

/** The first day of `now`'s month in UTC, as `YYYY-MM-01`: the account_usage row it counts in. */
export function periodOf(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`
}

/** When the month after `now`'s starts, in UTC: when the quota resets. */
export function periodEnd(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
}
