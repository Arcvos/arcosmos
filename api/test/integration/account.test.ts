// GET /account: the signed-in person's account and its usage. Writes to the loaded
// database; every person signed in here, with their keys and requests, is deleted after.
import { afterAll, expect, it, vi } from 'vitest'
import { AccountResponseSchema } from '../../src/v1/account-schemas.ts'
import { USAGE_DAYS } from '../../src/v1/account.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema, postJson, withKey } from '../helpers.ts'
import { asSignedIn, deleteTestUsers, signIn, type TestSession } from '../sessions.ts'

interface Key {
  id: string
  secret: string
}

afterAll(async () => {
  await deleteTestUsers()
  await closeDatabase()
})

async function createKey(session: TestSession, name: string): Promise<Key> {
  const { status, body } = await postJson('/api/v1/api-keys', { name }, asSignedIn(session))
  expect(status, JSON.stringify(body)).toBe(201)
  return body.data
}

async function recordedCount(key: Key): Promise<number> {
  const [{ n }] = await database()<{ n: number }[]>`
    select coalesce(sum(requests), 0)::int as n from api_usage_daily where api_key_id = ${key.id}`
  return n
}

/** Makes a request with the key, then waits for it to be recorded (that happens after the response). */
async function call(key: Key, path: string): Promise<number> {
  const before = await recordedCount(key)
  const { status } = await api(`/api/v1${path}`, withKey(key))
  await vi.waitFor(async () => expect(await recordedCount(key)).toBe(before + 1), { timeout: 10_000, interval: 25 })
  return status
}

async function getAccount(session: TestSession) {
  const { status, body } = await api('/api/v1/account', asSignedIn(session))
  expect(status, JSON.stringify(body)).toBe(200)
  expectSchema(AccountResponseSchema, body)
  return body.data
}

/** Today in UTC, as by_day writes dates. */
const todayUtc = () => new Date().toISOString().slice(0, 10)

describeWithDatabase('an account', () => {
  it('starts with no keys and no usage, over every day of the period', async () => {
    const session = await signIn('Vera Rubin')
    const account = await getAccount(session)
    const [free] = await database()`select * from plans where id = 'free'`
    expect(account).toMatchObject({
      name: 'Vera Rubin', role: 'owner',
      plan: { id: 'free', name: free.name, monthly_requests: Number(free.monthly_requests), max_active_keys: free.max_active_keys },
      quota: { limit: Number(free.monthly_requests), used: 0, remaining: Number(free.monthly_requests) },
      keys: { active: 0, max_active: free.max_active_keys },
    })
    expect(account.quota.period_start).toBe(`${todayUtc().slice(0, 7)}-01`)
    const { usage } = account
    expect(usage).toMatchObject({
      days: USAGE_DAYS, requests: 0, by_status: { success: 0, client_error: 0, server_error: 0 }, by_route: [], by_key: [],
    })
    expect(usage.by_day).toHaveLength(USAGE_DAYS)
    expect(usage.by_day.every((d: any) => d.requests === 0)).toBe(true)
    expect(usage.by_day.at(-1).date).toBe(todayUtc())
    expect(usage.from.slice(0, 10)).toBe(usage.by_day[0].date)
  })

  it('counts its keys\' requests, by status, day, route and key, and no one else\'s', async () => {
    const [session, other] = [await signIn(), await signIn()]
    const [a, b] = [await createKey(session, 'a'), await createKey(session, 'b')]
    expect(await call(a, '/catalogs')).toBe(200)
    expect(await call(a, '/catalogs/no-such-catalog')).toBe(404)
    expect(await call(b, '/catalogs?nope=1')).toBe(400)
    await api(`/api/v1/api-keys/${b.id}`, asSignedIn(session, { method: 'DELETE' }))
    await call(await createKey(other, 'someone else\'s'), '/catalogs')

    const account = await getAccount(session)
    const [{ n }] = await database()<{ n: number }[]>`
      select sum(requests)::int as n from api_usage_daily where api_key_id in ${database()([a.id, b.id])}`
    expect(n).toBe(3)
    const { usage } = account
    expect(usage.requests).toBe(n)
    expect(usage.by_status).toEqual({ success: 1, client_error: 2, server_error: 0 })
    expect(usage.by_day.reduce((sum: number, d: any) => sum + d.requests, 0)).toBe(n)
    expect(usage.by_day.at(-1).date).toBe(todayUtc())
    expect(usage.by_route.map((r: any) => [r.method, r.route, r.requests])).toEqual([
      ['GET', '/catalogs', 2],
      ['GET', '/catalogs/{id}', 1],
    ])
    expect(usage.by_key.map((k: any) => [k.id, k.requests, k.revoked_at === null])).toEqual([
      [a.id, 2, true],
      [b.id, 1, false],
    ])
    expect(account.keys.active).toBe(1)

    // Looking at usage isn't recorded, so it doesn't add to it.
    expect((await getAccount(session)).usage.requests).toBe(n)
  })

  it('lists every unrevoked key, used or not, and leaves out revoked keys unused in the period', async () => {
    const session = await signIn()
    const [unused, revoked] = [await createKey(session, 'unused'), await createKey(session, 'revoked')]
    await api(`/api/v1/api-keys/${revoked.id}`, asSignedIn(session, { method: 'DELETE' }))
    const { usage } = await getAccount(session)
    expect(usage.by_key).toEqual([
      { id: unused.id, name: 'unused', prefix: unused.secret.slice(0, 10), revoked_at: null, connection: null, requests: 0, last_request_at: null },
    ])
  })
})
