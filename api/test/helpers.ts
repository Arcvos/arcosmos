// Shared test helpers: calling the Worker, checking responses against their schemas
// strictly, and reading the database for independent answers.
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, type TestContext } from 'vitest'
import type { z } from 'zod'
import { openDatabase, type Sql } from '../src/db.ts'
import app from '../src/index.ts'
import type { Limiter } from '../src/v1/rate-limit.ts'
import { TEST_KEY, type FixtureKey } from './fixture-keys.ts'
import { NEEDS_FULL_DATA } from './full-data.ts'

/** Whether the loaded database is configured (DATABASE_URL in .dev.vars). */
export const hasDatabase = Boolean(env.DATABASE_URL)

/** A describe block that needs the loaded database, skipped without it. */
export const describeWithDatabase = describe.skipIf(!hasDatabase)

/** Whether that database is the fixture CI loads (AGENTS.md, The fixture database). */
export const onFixture = env.ARCOSMOS_TEST_DATABASE === 'fixture'

/** Why a test of SIMBAD's magnitudes can't run where simbad.flux isn't loaded. */
export const NO_FLUX = "simbad.flux isn't loaded: SIMBAD was harvested before its magnitudes were added"

/**
 * Skips the running test because the database lacks what `reason` says: on the fixture, the
 * run lists it with that reason. For a test only the full data can answer, call it first
 * thing `if (onFixture)`. Prefer adding what it needs to db/fixture/selection.toml.
 */
export function skipWithoutFullData(ctx: TestContext, reason: string): never {
  return ctx.skip(`${NEEDS_FULL_DATA}${reason}`)
}

/**
 * For a test that finds its data missing and returns: `if (!row) return missing('JMDC')`. A
 * database loaded only in part passes over it. On the fixture it's an error, since the
 * fixture is meant to hold what the tests need.
 */
export function missing(what: string): void {
  if (onFixture) throw new Error(`The fixture database lacks ${what}: add it to db/fixture/selection.toml.`)
}

export interface ApiResponse<T = any> {
  status: number
  body: T
}

/** `init` with a key's Authorization header added. */
export function withKey(key: Pick<FixtureKey, 'secret'>, init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${key.secret}`)
  return { ...init, headers }
}

async function send<T>(path: string, init?: RequestInit): Promise<ApiResponse<T>> {
  const response = await exports.default.fetch(new Request(`https://api.test${path}`, init))
  const text = await response.text()
  return { status: response.status, body: (text ? JSON.parse(text) : null) as T }
}

/**
 * Calls the Worker's own fetch handler, as a client would, with the test file's key
 * (fixture-keys.ts) unless the request sends its own Authorization header.
 */
export async function api<T = any>(path: string, init?: RequestInit): Promise<ApiResponse<T>> {
  return send(path, new Headers(init?.headers).has('authorization') ? init : withKey(TEST_KEY, init))
}

/** The same call with no API key at all. */
export function apiWithoutKey<T = any>(path: string, init?: RequestInit): Promise<ApiResponse<T>> {
  return send(path, init)
}

/** A POST with a JSON body. */
export function postJson(path: string, body: unknown, init: RequestInit = {}): Promise<ApiResponse> {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'application/json')
  return api(path, { ...init, method: 'POST', headers, body: JSON.stringify(body) })
}

/** A rate limiter that answers every request the same way, and keeps the keys it was asked about. */
export function fakeLimiter(success: boolean): Limiter & { keys: string[] } {
  const keys: string[] = []
  return { keys, limit: async ({ key }) => (keys.push(key), { success }) }
}

/** An Analytics Engine dataset that keeps the data points written to it, or with `fail`, throws on every write. */
export function fakeDataset(fail = false): AnalyticsEngineDataset & { points: AnalyticsEngineDataPoint[] } {
  const points: AnalyticsEngineDataPoint[] = []
  return {
    points,
    writeDataPoint(point) {
      if (fail) throw new Error('the fake dataset fails')
      if (point) points.push(point)
    },
  }
}

/**
 * Calls the Worker with some of its bindings replaced, such as a rate limiter by a fake.
 * Resolves once the work it left for after the response (recording the request) is done.
 * `origin` is the origin the request names: the API's, or the site's for /auth/*.
 */
export async function apiWithBindings(
  path: string, init: RequestInit, bindings: Partial<Cloudflare.Env>, origin = 'https://api.test',
): Promise<{ response: Response; body: any }> {
  const ctx = createExecutionContext()
  const response = await app.request(`${origin}${path}`, init, { ...env, ...bindings }, ctx)
  const text = await response.text()
  await waitOnExecutionContext(ctx)
  return { response, body: text ? JSON.parse(text) : null }
}

/** Sorts object keys at every level, so two values compare regardless of key order. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sortKeys(v)]))
  }
  return value
}

/**
 * Asserts `body` matches `schema` and has no field the schema doesn't declare (Zod strips
 * undeclared keys, so the parsed copy would differ from the original).
 */
export function expectSchema(schema: z.ZodType, body: unknown): void {
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    expect.fail(`response doesn't match its schema: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`)
  }
  expect(sortKeys(parsed.data), 'response has fields its schema does not declare').toEqual(sortKeys(body))
}

/** Pages through a cursor-paginated route, returning every item and the pages' totals. */
export async function allPages<T = any>(path: string, maxPages = 500, init?: RequestInit): Promise<{ items: T[]; totals: number[]; pages: number }> {
  const items: T[] = []
  const totals: number[] = []
  let cursor: string | null = null
  let pages = 0
  do {
    const separator = path.includes('?') ? '&' : '?'
    const { status, body }: ApiResponse = await api(`${path}${cursor ? `${separator}cursor=${encodeURIComponent(cursor)}` : ''}`, init)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    items.push(...body.data)
    totals.push(body.metadata.page.total)
    cursor = body.metadata.page.next_cursor
    pages++
  } while (cursor && pages < maxPages)
  expect(cursor, `more than ${maxPages} pages`).toBeNull()
  return { items, totals, pages }
}

let client: Sql | undefined

/** A database client for independent answers (closed by closeDatabase in afterAll). */
export function database(): Sql {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
  return (client ??= openDatabase(env.DATABASE_URL))
}

export async function closeDatabase(): Promise<void> {
  await client?.end()
  client = undefined
}
