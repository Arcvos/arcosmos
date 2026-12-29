// Finding the key a request presents, by its hash, with what the request needs to know of
// its account: the plan's quota and rate tier, and how many requests the account has made
// this month. One query, so a request's key, quota and rate limit cost a single round trip.
// A module of its own so the tests can stand in for the database when there is none
// (test/setup.ts).
import type { Sql } from '../db.ts'
import type { RateTier } from './rate-limit.ts'

/** The account a key belongs to, as the quota and the rate limit need it. */
export interface AccountQuota {
  id: string
  /** The plan's id, such as `free`, and its name. */
  plan: string
  plan_name: string
  monthly_requests: number
  rate_tier: RateTier
  /** Requests counted this month before this one (account_usage). */
  used: number
}

export interface KeyRecord {
  id: string
  /** The first-party client the key belongs to, such as `arcosmos-web`; null for most keys. */
  client: string | null
  revoked_at: Date | null
  /** The key's account; null for a first-party key, which belongs to none. */
  account: AccountQuota | null
}

interface Row {
  id: string
  client: string | null
  revoked_at: Date | null
  account_id: string | null
  plan: string | null
  plan_name: string | null
  monthly_requests: number | null
  rate_tier: RateTier | null
  used: number
}

/**
 * The key whose SHA-256 is `digest`, revoked or not, or undefined when there is none.
 * `period` is the month to read usage for, as `YYYY-MM-01` (period.ts).
 */
export function findKey(db: () => Sql, digest: string, period: string): Promise<KeyRecord | undefined> {
  return lookUp(db, period, (sql) => sql`k.secret_sha256 = ${digest}`)
}

/**
 * The key with this id, as findKey gives it: for a request the API makes for a connection
 * (an OAuth client's grant, oauth.ts), which presents the connection's id, never a secret.
 */
export function findKeyById(db: () => Sql, id: string, period: string): Promise<KeyRecord | undefined> {
  return lookUp(db, period, (sql) => sql`k.id = ${id}`)
}

/** How many of the oldest keys untaggedKeys reads: about a megabyte in an isolate. */
const OLDEST_KEYS = 10_000

/**
 * The digests of the keys in use that may carry no tag (issueKey in keys.ts): the oldest,
 * since every key the API makes now is tagged, and the first-party ones, which ingest makes.
 * A connection's key is never sent. For telling good keys from invented ones (key-guard.ts).
 */
export async function untaggedKeys(db: () => Sql): Promise<string[]> {
  const rows = await db()<{ secret_sha256: string }[]>`
    (select secret_sha256 from api_keys
     where revoked_at is null and oauth_client_id is null and client is null
     order by created_at limit ${OLDEST_KEYS})
    union all
    select secret_sha256 from api_keys where revoked_at is null and client is not null`
  return rows.map((row) => row.secret_sha256)
}

async function lookUp(db: () => Sql, period: string, where: (sql: Sql) => ReturnType<Sql>): Promise<KeyRecord | undefined> {
  const sql = db()
  const [row] = await sql<Row[]>`
    select k.id, k.client, k.revoked_at, k.account_id,
      p.id as plan, p.name as plan_name, p.monthly_requests::float8 as monthly_requests, p.rate_tier,
      coalesce(u.requests, 0)::float8 as used
    from api_keys k
    left join accounts a on a.id = k.account_id
    left join plans p on p.id = a.plan_id
    left join account_usage u on u.account_id = k.account_id and u.period = ${period}
    where ${where(sql)}`
  if (!row) return undefined
  const { account_id, plan, plan_name, monthly_requests, rate_tier, used, ...key } = row
  return {
    ...key,
    account: account_id === null ? null : {
      id: account_id, plan: plan!, plan_name: plan_name!, monthly_requests: monthly_requests!, rate_tier: rate_tier!, used,
    },
  }
}
