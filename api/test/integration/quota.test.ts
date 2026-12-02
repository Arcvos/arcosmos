// Monthly quotas and plans (src/v1/quota.ts, db/migrations/0013): what counts and by how
// much, the quota headers, refusal once the month's quota is used, and what a plan sets.
// Writes to the loaded database; every person signed in here, with their accounts, keys,
// requests and usage, is deleted after (test/sessions.ts).
import { exports } from 'cloudflare:workers'
import { afterAll, expect, it, vi } from 'vitest'
import { AccountResponseSchema } from '../../src/v1/account-schemas.ts'
import { periodEnd, periodOf } from '../../src/v1/period.ts'
import { QuotaExceededSchema } from '../../src/v1/schemas.ts'
import {
  api, apiWithBindings, closeDatabase, database, describeWithDatabase, expectSchema, fakeLimiter, postJson, withKey,
} from '../helpers.ts'
import { asSignedIn, deleteTestUsers, signIn, type TestSession } from '../sessions.ts'

interface Key {
  id: string
  secret: string
}

interface Signed {
  session: TestSession
  account: string
  key: Key
}

afterAll(async () => {
  await deleteTestUsers()
  await closeDatabase()
})

/** Someone signed in, on `plan`, with a key. */
async function accountWithKey(plan = 'free'): Promise<Signed> {
  const session = await signIn()
  const { status, body } = await postJson('/api/v1/api-keys', { name: 'Quota test' }, asSignedIn(session))
  expect(status, JSON.stringify(body)).toBe(201)
  const [{ id }] = await database()<{ id: string }[]>`select id from accounts where personal_user_id = ${session.userId}`
  if (plan !== 'free') await database()`update accounts set plan_id = ${plan} where id = ${id}`
  return { session, account: id, key: body.data }
}

/** The account's count this month, as account_usage holds it. */
async function used(account: string): Promise<number> {
  const [row] = await database()<{ requests: number }[]>`
    select requests::float8 as requests from account_usage where account_id = ${account} and period = ${periodOf(new Date())}`
  return row?.requests ?? 0
}

/** Waits for the count to reach `expected`: requests are counted after their response. */
async function usedReaches(account: string, expected: number): Promise<void> {
  await vi.waitFor(async () => expect(await used(account)).toBe(expected), { timeout: 10_000, interval: 25 })
}

/** How many of the key's requests its daily counts hold: they are written with the month's count. */
async function logged(key: Key): Promise<number> {
  const [{ n }] = await database()<{ n: number }[]>`
    select coalesce(sum(requests), 0)::int as n from api_usage_daily where api_key_id = ${key.id}`
  return n
}

/** A request with the key, as a client would make it, with its headers. */
function send(key: Key, path: string, init: RequestInit = {}): Promise<Response> {
  return exports.default.fetch(new Request(`https://api.test/api/v1${path}`, withKey(key, init)))
}

describeWithDatabase('counting', () => {
  it('counts each answered request, 4xx included, and a batch resolve by its identifiers', async () => {
    const { account, key } = await accountWithKey()
    expect((await api('/api/v1/catalogs', withKey(key))).status).toBe(200)
    expect((await api('/api/v1/catalogs/no-such-catalog', withKey(key))).status).toBe(404)
    expect((await api('/api/v1/catalogs?nope=1', withKey(key))).status).toBe(400)
    await usedReaches(account, 3)

    // 25 identifiers cost 3 requests: one per 10, rounded up.
    const identifiers = Array.from({ length: 25 }, (_, i) => `HD ${1000 + i}`)
    expect((await postJson('/api/v1/objects/resolve', { identifiers }, withKey(key))).status).toBe(200)
    await usedReaches(account, 6)
    expect(await logged(key)).toBe(4)
  })

  it('counts a cross-match by its positions, as a batch resolve', async () => {
    const { account, key } = await accountWithKey()
    // 25 positions cost 3 requests: one per 10, rounded up.
    const positions = Array.from({ length: 25 }, (_, i) => ({ ra: 10 + i, dec: 20 }))
    expect((await postJson('/api/v1/sky/match', { positions, radius: '1 arcsec' }, withKey(key))).status).toBe(200)
    await usedReaches(account, 3)
  })

  it('leaves out the account routes, so checking usage doesn\'t add to it', async () => {
    const { account, key } = await accountWithKey()
    await api('/api/v1/catalogs', withKey(key))
    await usedReaches(account, 1)
    expect((await api('/api/v1/account', withKey(key))).status).toBe(200)
    expect((await api(`/api/v1/api-keys/${key.id}`, withKey(key))).status).toBe(200)
    await api('/api/v1/catalogs', withKey(key))
    await usedReaches(account, 2)
    expect(await logged(key)).toBe(2)
  })

  it('leaves out a request refused by the rate limit, though the log keeps it', async () => {
    const { account, key } = await accountWithKey()
    const { response } = await apiWithBindings('/api/v1/catalogs', withKey(key), { RL_FREE: fakeLimiter(false) })
    expect(response.status).toBe(429)
    // apiWithBindings waits for the work done after the response, so the record is in.
    expect(await logged(key)).toBe(1)
    expect(await used(account)).toBe(0)
  })

  it('starts each month at zero', async () => {
    const { account, key } = await accountWithKey()
    const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 15))
    await database()`
      insert into account_usage (account_id, period, requests) values (${account}, ${periodOf(lastMonth)}, 1000000)`
    expect((await api('/api/v1/catalogs', withKey(key))).status).toBe(200)
    await usedReaches(account, 1)
  })
})

describeWithDatabase('the quota headers', () => {
  it('say the limit, what is left after the request, and when the month ends', async () => {
    const { account, key } = await accountWithKey()
    const [{ monthly_requests }] = await database()<{ monthly_requests: number }[]>`
      select monthly_requests::float8 as monthly_requests from plans where id = 'free'`
    const first = await send(key, '/catalogs')
    expect(first.headers.get('x-quota-limit')).toBe(String(monthly_requests))
    expect(first.headers.get('x-quota-remaining')).toBe(String(monthly_requests - 1))
    expect(first.headers.get('x-quota-reset')).toBe(periodEnd(new Date()).toISOString())
    await usedReaches(account, 1)
    const second = await send(key, '/catalogs')
    expect(second.headers.get('x-quota-remaining')).toBe(String(monthly_requests - 2))
  })

  it('aren\'t on the account routes, which aren\'t counted', async () => {
    const { key } = await accountWithKey()
    const response = await send(key, '/account')
    expect(response.status).toBe(200)
    expect(response.headers.get('x-quota-limit')).toBeNull()
  })
})

describeWithDatabase('a used-up quota', () => {
  it('refuses counted requests with 429 quota_exceeded until the month ends, and still shows the account', async () => {
    const { account, key } = await accountWithKey()
    const [{ monthly_requests }] = await database()<{ monthly_requests: number }[]>`
      select monthly_requests::float8 as monthly_requests from plans where id = 'free'`
    await database()`
      insert into account_usage (account_id, period, requests) values (${account}, ${periodOf(new Date())}, ${monthly_requests})`

    const refused = await send(key, '/catalogs')
    expect(refused.status).toBe(429)
    const body = await refused.json<any>()
    expectSchema(QuotaExceededSchema, body)
    const reset = periodEnd(new Date())
    expect(body.error.details).toEqual({ plan: 'free', limit: monthly_requests, used: monthly_requests, resets_at: reset.toISOString() })
    expect(refused.headers.get('x-quota-remaining')).toBe('0')
    const retryAfter = Number(refused.headers.get('retry-after'))
    expect(retryAfter).toBeGreaterThan(0)
    expect(retryAfter).toBeLessThanOrEqual(Math.ceil((reset.getTime() - Date.now()) / 1000) + 1)

    // The refusal is logged, but not counted.
    await vi.waitFor(async () => expect(await logged(key)).toBe(1), { timeout: 10_000, interval: 25 })
    expect(await used(account)).toBe(monthly_requests)

    // The account routes still answer, so its usage can be seen and its keys managed.
    const { status, body: shown } = await api('/api/v1/account', withKey(key))
    expect(status).toBe(200)
    expect(shown.data.quota).toMatchObject({ limit: monthly_requests, used: monthly_requests, remaining: 0 })
  })
})

describeWithDatabase('a plan', () => {
  it('sets the account\'s key limit', async () => {
    const { session } = await accountWithKey('starter')
    const [{ max_active_keys }] = await database()<{ max_active_keys: number }[]>`
      select max_active_keys from plans where id = 'starter'`
    // accountWithKey made the first.
    for (let i = 1; i < max_active_keys; i++) {
      expect((await postJson('/api/v1/api-keys', {}, asSignedIn(session))).status, `key ${i + 1}`).toBe(201)
    }
    const refused = await postJson('/api/v1/api-keys', {}, asSignedIn(session))
    expect(refused.status).toBe(409)
    expect(refused.body.error.message).toContain('Starter')
    const list = await api('/api/v1/api-keys', asSignedIn(session))
    expect(list.body.metadata.max_active_keys).toBe(max_active_keys)
  })

  it('sets the burst limit the account\'s keys share, counted by account', async () => {
    const { account, key } = await accountWithKey('pro')
    const [free, pro] = [fakeLimiter(true), fakeLimiter(true)]
    const { response } = await apiWithBindings('/api/v1/catalogs', withKey(key), { RL_FREE: free, RL_PRO: pro })
    expect(response.status).toBe(200)
    expect(pro.keys).toEqual([account])
    expect(free.keys).toEqual([])
  })

  it('is what GET /account shows, read with one of the account\'s keys', async () => {
    const { key } = await accountWithKey('starter')
    const { status, body } = await api('/api/v1/account', withKey(key))
    expect(status).toBe(200)
    expectSchema(AccountResponseSchema, body)
    const [starter] = await database()`select * from plans where id = 'starter'`
    expect(body.data.role).toBeNull()
    expect(body.data.plan).toMatchObject({
      id: 'starter', name: starter.name, monthly_requests: Number(starter.monthly_requests), max_active_keys: starter.max_active_keys,
    })
    expect(body.data.quota.resets_at).toBe(periodEnd(new Date()).toISOString())
  })
})
