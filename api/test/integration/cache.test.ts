// The response cache (src/v1/cache.ts): a repeated GET of a data route is a hit, still
// checked, counted and recorded as its caller's own request, and nothing else is cached.
// Reads the loaded database; every person signed in here is deleted after (test/sessions.ts).
//
// The cache is shared by every test file, so each test asks for a cone at a random
// position no other test asks for, and its first request is a miss.
import { afterAll, describe, expect, it, vi } from 'vitest'
import { SETTLE_MS } from '../../src/v1/cache.ts'
import { SkyConeResponseSchema } from '../../src/v1/cone.ts'
import { periodOf } from '../../src/v1/period.ts'
import { CLIENT_KEY, TEST_KEY, TEST_PLAN } from '../fixture-keys.ts'
import {
  apiWithBindings, closeDatabase, database, expectSchema, fakeDataset, fakeLimiter, hasDatabase, postJson, withKey,
} from '../helpers.ts'
import { asSignedIn, deleteTestUsers, signIn } from '../sessions.ts'

afterAll(async () => {
  await deleteTestUsers()
  await closeDatabase()
})

/** Whether the last change to served data has settled; until it has, nothing is cached. */
async function settled(): Promise<boolean> {
  const [{ changed_at }] = await database()<{ changed_at: number | null }[]>`
    select extract(epoch from greatest(
      (select max(finished_at) from ingestion_runs where status in ('succeeded', 'failed')),
      (select max(applied_at) from schema_migrations)
    ))::float8 * 1000 as changed_at`
  return Date.now() - (changed_at ?? 0) >= SETTLE_MS
}

/** Needs the loaded database, and skips while its last change settles. */
const describeCached = describe.skipIf(!hasDatabase || !(await settled()))

/** A cone no other request asks for. */
function uniqueCone(): { ra: string; dec: string; radius: string } {
  return { ra: (Math.random() * 359).toFixed(6), dec: (Math.random() * 170 - 85).toFixed(6), radius: '20 arcsec' }
}

const conePath = ({ ra, dec, radius }: ReturnType<typeof uniqueCone>) =>
  `/api/v1/sky/cone?ra=${ra}&dec=${dec}&radius=${encodeURIComponent(radius)}`

/** A GET with a key, waiting for the work done after the response (caching, recording). */
function get(path: string, key: { secret: string } = TEST_KEY, bindings: Partial<Cloudflare.Env> = {}) {
  return apiWithBindings(path, withKey(key), bindings)
}

/** Someone signed in on the free plan, with a key of their own account. */
async function freeAccountKey(): Promise<{ account: string; key: { id: string; secret: string } }> {
  const session = await signIn()
  const { status, body } = await postJson('/api/v1/api-keys', { name: 'Cache test' }, asSignedIn(session))
  expect(status, JSON.stringify(body)).toBe(201)
  const [{ id }] = await database()<{ id: string }[]>`select id from accounts where personal_user_id = ${session.userId}`
  return { account: id, key: body.data }
}

describeCached('a repeated request', () => {
  it('is a hit, answered with the same body', async () => {
    const path = conePath(uniqueCone())
    const first = await get(path)
    expect(first.response.status, JSON.stringify(first.body)).toBe(200)
    expect(first.response.headers.get('x-cache')).toBe('MISS')

    const second = await get(path)
    expect(second.response.status).toBe(200)
    expect(second.response.headers.get('x-cache')).toBe('HIT')
    expect(second.response.headers.get('content-type')).toMatch(/^application\/json/)
    expectSchema(SkyConeResponseSchema, second.body)
    expect(second.body).toEqual(first.body)
  })

  it('shares its entry with the same query in another order or encoding', async () => {
    const cone = uniqueCone()
    expect((await get(conePath(cone))).response.headers.get('x-cache')).toBe('MISS')
    const reordered = `/api/v1/sky/cone?radius=${cone.radius.replace(' ', '+')}&dec=${cone.dec}&ra=${cone.ra}`
    expect((await get(reordered)).response.headers.get('x-cache')).toBe('HIT')
  })

  it('misses under another deployed version', async () => {
    const path = conePath(uniqueCone())
    await get(path)
    expect((await get(path)).response.headers.get('x-cache')).toBe('HIT')
    const other = { CF_VERSION_METADATA: { id: crypto.randomUUID(), tag: '', timestamp: new Date().toISOString() } }
    expect((await get(path, TEST_KEY, other)).response.headers.get('x-cache')).toBe('MISS')
  })
})

describeCached('a hit', () => {
  it('is counted, recorded and quota-stamped for the caller who made it', async () => {
    const { account, key } = await freeAccountKey()
    const [{ monthly_requests }] = await database()<{ monthly_requests: number }[]>`
      select monthly_requests::float8 as monthly_requests from plans where id = 'free'`
    const path = conePath(uniqueCone())

    // Another account's key fills the entry; the free account's request is then a hit.
    expect((await get(path)).response.headers.get('x-cache')).toBe('MISS')
    const hit = await get(path, key)
    expect(hit.response.headers.get('x-cache')).toBe('HIT')
    expect(hit.response.headers.get('x-quota-limit')).toBe(String(monthly_requests))
    expect(hit.response.headers.get('x-quota-remaining')).toBe(String(monthly_requests - 1))
    expect(hit.response.headers.get('retry-after')).toBeNull()
    expect(hit.response.headers.get('access-control-allow-origin')).toBe('*')
    expect(hit.response.headers.get('access-control-expose-headers')).toMatch(/X-Quota-Limit/i)

    // apiWithBindings waits for the work after the response, so the count is in.
    const [{ n }] = await database()<{ n: number }[]>`
      select coalesce(sum(requests), 0)::int as n from api_usage_daily where api_key_id = ${key.id}`
    expect(n).toBe(1)
    await vi.waitFor(async () => {
      const [row] = await database()<{ requests: number }[]>`
        select requests::float8 as requests from account_usage where account_id = ${account} and period = ${periodOf(new Date())}`
      expect(row?.requests).toBe(1)
    }, { timeout: 10_000, interval: 25 })

    // The test key's own plan, on the same entry.
    const own = await get(path)
    expect(own.response.headers.get('x-cache')).toBe('HIT')
    expect(own.response.headers.get('x-quota-limit')).toBe(String(TEST_PLAN.monthly_requests))

    // A first-party key has no quota, so no quota headers. Its data point records the hit.
    const dataset = fakeDataset()
    const site = await get(path, CLIENT_KEY, { REQUESTS: dataset })
    expect(site.response.headers.get('x-cache')).toBe('HIT')
    expect(site.response.headers.get('x-quota-limit')).toBeNull()
    expect(dataset.points.map((p) => p.blobs?.[3])).toEqual(['HIT'])
  })

  it('costs a site visitor nothing against the limit on requests that reach the database', async () => {
    const path = conePath(uniqueCone())
    const visitor = { 'x-arcosmos-visitor': '203.0.113.21' }
    const miss = fakeLimiter(true)
    const first = await apiWithBindings(path, withKey(CLIENT_KEY, { headers: visitor }), { RL_UNCACHED: miss })
    expect(first.response.headers.get('x-cache')).toBe('MISS')
    expect(miss.keys).toEqual([`${CLIENT_KEY.id}:203.0.113.21`])

    // Over the limit, the visitor is still answered what the cache holds.
    const refusing = fakeLimiter(false)
    const hit = await apiWithBindings(path, withKey(CLIENT_KEY, { headers: visitor }), { RL_UNCACHED: refusing })
    expect(hit.response.status).toBe(200)
    expect(hit.response.headers.get('x-cache')).toBe('HIT')
    expect(refusing.keys).toEqual([])
  })
})

describeCached('the cache', () => {
  it('leaves out the account routes', async () => {
    for (let i = 0; i < 2; i++) {
      const account = await get('/api/v1/account')
      expect(account.response.status).toBe(200)
      expect(account.response.headers.get('x-cache')).toBeNull()
    }
    const { key } = await freeAccountKey()
    for (let i = 0; i < 2; i++) {
      const own = await get(`/api/v1/api-keys/${key.id}`, key)
      expect(own.response.status).toBe(200)
      expect(own.response.headers.get('x-cache')).toBeNull()
    }
  })

  it('leaves out POST requests', async () => {
    for (let i = 0; i < 2; i++) {
      const headers = { 'content-type': 'application/json' }
      const { response } = await apiWithBindings('/api/v1/objects/resolve',
        withKey(TEST_KEY, { method: 'POST', headers, body: JSON.stringify({ identifiers: ['Vega'] }) }), {})
      expect(response.status).toBe(200)
      expect(response.headers.get('x-cache')).toBeNull()
    }
  })

  it('stores no answer but a 200', async () => {
    const missing = `/api/v1/objects/${encodeURIComponent(`No such object ${crypto.randomUUID()}`)}`
    const invalid = `${conePath(uniqueCone())}&nope=1`
    for (const path of [missing, invalid]) {
      const first = await get(path)
      expect(first.response.status).not.toBe(200)
      expect(first.response.headers.get('x-cache')).toBe('MISS')
      expect((await get(path)).response.headers.get('x-cache')).toBe('MISS')
    }
  })
})
