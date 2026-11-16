// Shared test helpers: calling the Worker, checking responses against their schemas
// strictly, and reading the database for independent answers.
import { env, exports } from 'cloudflare:workers'
import { describe, expect } from 'vitest'
import type { z } from 'zod'
import { openDatabase, type Sql } from '../src/db.ts'

/** Whether the loaded database is configured (DATABASE_URL in .dev.vars). */
export const hasDatabase = Boolean(env.DATABASE_URL)

/** A describe block that needs the loaded database, skipped without it. */
export const describeWithDatabase = describe.skipIf(!hasDatabase)

export interface ApiResponse<T = any> {
  status: number
  body: T
}

/** Calls the Worker's own fetch handler, as a client would. */
export async function api<T = any>(path: string, init?: RequestInit): Promise<ApiResponse<T>> {
  const response = await exports.default.fetch(new Request(`https://api.test${path}`, init))
  const text = await response.text()
  return { status: response.status, body: (text ? JSON.parse(text) : null) as T }
}

/** A POST with a JSON body. */
export function postJson(path: string, body: unknown): Promise<ApiResponse> {
  return api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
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
