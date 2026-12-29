// API keys: creating one for an account, using it, reading what it was used for, and
// revoking it. Writes to the loaded database; every person the tests sign in, and their
// accounts, keys and usage, is deleted after (test/sessions.ts).
//
// Keys are created as the website creates them: with the test file's first-party key, for
// someone signed in. Each test signs in its own person, so key limits never collide.
import { env, exports } from 'cloudflare:workers'
import { afterAll, expect, it, vi } from 'vitest'
import {
  ApiKeyResponseSchema, ApiKeysResponseSchema, KeyLimitReachedSchema,
  NewApiKeyResponseSchema, RevokedApiKeyResponseSchema, SignInRequiredSchema,
} from '../../src/v1/api-keys-schemas.ts'
import { KEY_PATTERN, generateKey, isTagged, keyDigest } from '../../src/v1/keys.ts'
import { ForbiddenSchema, InvalidApiKeySchema, InvalidRequestSchema } from '../../src/v1/schemas.ts'
import { CLIENT_KEY } from '../fixture-keys.ts'
import {
  allPages, api, apiWithBindings, closeDatabase, database, describeWithDatabase, expectSchema, fakeLimiter, postJson, withKey,
} from '../helpers.ts'
import { asSignedIn, deleteTestUsers, signIn, type TestSession } from '../sessions.ts'

interface Key {
  id: string
  secret: string
}

/** How many unrevoked keys a new account's plan (Free) allows, as plans holds it. */
async function freeKeyLimit(): Promise<number> {
  const [{ max_active_keys }] = await database()<{ max_active_keys: number }[]>`select max_active_keys from plans where id = 'free'`
  return max_active_keys
}

afterAll(async () => {
  await deleteTestUsers()
  await closeDatabase()
})

/** Creates a key for `session`'s account, or for a newly signed-in person. */
async function createKey(name = 'Integration test', session?: TestSession): Promise<Key> {
  const { status, body } = await postJson('/api/v1/api-keys', { name }, asSignedIn(session ?? await signIn()))
  expect(status, JSON.stringify(body)).toBe(201)
  return body.data
}

/** How many of a key's requests its daily counts hold. */
async function recordedCount(key: Pick<Key, 'id'>): Promise<number> {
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

describeWithDatabase('creating a key', () => {
  it('returns the key once, stores only its hash, and sends no-store', async () => {
    const session = await signIn()
    const response = await exports.default.fetch(new Request('https://api.test/api/v1/api-keys', {
      ...asSignedIn(session, { headers: { 'content-type': 'application/json' } }),
      method: 'POST',
      body: JSON.stringify({ name: '  Thesis pipeline ' }),
    }))
    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json<any>()
    expectSchema(NewApiKeyResponseSchema, body)

    const { secret, prefix, name, revoked_at } = body.data
    expect(secret).toMatch(KEY_PATTERN)
    expect(prefix).toBe(secret.slice(0, 10))
    expect(name).toBe('Thesis pipeline')
    expect(revoked_at).toBeNull()

    const [row] = await database()`select * from api_keys where id = ${body.data.id}`
    expect(row.secret_sha256).toBe(await keyDigest(secret))
    expect(Object.values(row)).not.toContain(secret)
  })

  it('gives it to the person\'s own account, made on first use, with them as its owner', async () => {
    const session = await signIn('Ada Lovelace')
    const key = await createKey('Mine', session)
    const [row] = await database()`
      select a.name, a.personal_user_id, m.role, k.created_by, k.client
      from api_keys k
      join accounts a on a.id = k.account_id
      join account_members m on m.account_id = a.id and m.user_id = ${session.userId}
      where k.id = ${key.id}`
    expect(row).toEqual({
      name: 'Ada Lovelace', personal_user_id: session.userId, role: 'owner', created_by: session.userId, client: null,
    })
  })

  it('needs no body', async () => {
    const { status, body } = await api('/api/v1/api-keys', asSignedIn(await signIn(), { method: 'POST' }))
    expect(status).toBe(201)
    expect(body.data.name).toBeNull()
  })

  it('starts with no usage', async () => {
    const key = await createKey()
    const { status, body } = await api(`/api/v1/api-keys/${key.id}`, withKey(key))
    expect(status).toBe(200)
    expectSchema(ApiKeyResponseSchema, body)
    expect(body.data.usage).toEqual({ requests: 0, first_request_at: null, last_request_at: null, routes: [] })
  })

  it('allows as many unrevoked keys as the account\'s plan does, and another once one is revoked', async () => {
    const MAX_ACTIVE_KEYS = await freeKeyLimit()
    const session = await signIn()
    const keys = []
    for (let i = 0; i < MAX_ACTIVE_KEYS; i++) keys.push(await createKey(`key ${i}`, session))
    const refused = await postJson('/api/v1/api-keys', {}, asSignedIn(session))
    expect(refused.status).toBe(409)
    expectSchema(KeyLimitReachedSchema, refused.body)

    // Someone else's limit is their own.
    await createKey('other', await signIn())

    expect((await api(`/api/v1/api-keys/${keys[0].id}`, asSignedIn(session, { method: 'DELETE' }))).status).toBe(200)
    await createKey('after revoking', session)
  })

  it('lets only one of two requests at once take the last place', async () => {
    const MAX_ACTIVE_KEYS = await freeKeyLimit()
    const session = await signIn()
    for (let i = 0; i < MAX_ACTIVE_KEYS - 1; i++) await createKey(`key ${i}`, session)
    const results = await Promise.all([1, 2].map(() => postJson('/api/v1/api-keys', {}, asSignedIn(session))))
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
  })
})

describeWithDatabase('an account\'s keys', () => {
  it('lists them, newest first, revoked ones included, and no one else\'s', async () => {
    const session = await signIn()
    const first = await createKey('first', session)
    await api(`/api/v1/api-keys/${first.id}`, asSignedIn(session, { method: 'DELETE' }))
    const second = await createKey('second', session)
    await createKey('someone else\'s', await signIn())

    const { status, body } = await api('/api/v1/api-keys', asSignedIn(session))
    expect(status).toBe(200)
    expectSchema(ApiKeysResponseSchema, body)
    expect(body.data.map((k: any) => [k.id, k.name, k.revoked_at === null])).toEqual([
      [second.id, 'second', true],
      [first.id, 'first', false],
    ])
    expect(body.metadata).toMatchObject({ active_keys: 1, max_active_keys: await freeKeyLimit(), page: { total: 2, next_cursor: null } })
    expect(body.metadata.account.name).toBe('Test User')
    expect(JSON.stringify(body)).not.toContain(second.secret)
  })

  it('pages them as one large page would', async () => {
    const session = await signIn()
    // Revoking each key makes room for the next, past the limit on unrevoked keys.
    for (let i = 0; i < 5; i++) {
      const key = await createKey(`key ${i}`, session)
      if (i < 4) await api(`/api/v1/api-keys/${key.id}`, asSignedIn(session, { method: 'DELETE' }))
    }
    const all = await api('/api/v1/api-keys?limit=100', asSignedIn(session))
    const paged = await allPages('/api/v1/api-keys?limit=2', 10, asSignedIn(session))
    expect(paged.items).toEqual(all.body.data)
    expect(paged.pages).toBe(3)
    expect(new Set(paged.totals)).toEqual(new Set([5]))
  })

  it('refuses one account\'s cursor on another account\'s list', async () => {
    const [a, b] = [await signIn(), await signIn()]
    for (let i = 0; i < 2; i++) await createKey(`key ${i}`, a)
    const { body } = await api('/api/v1/api-keys?limit=1', asSignedIn(a))
    const cursor = body.metadata.page.next_cursor
    expect(cursor).toBeTruthy()
    const other = await api(`/api/v1/api-keys?cursor=${encodeURIComponent(cursor)}`, asSignedIn(b))
    expect(other.status).toBe(400)
    expectSchema(InvalidRequestSchema, other.body)
  })

  it('may be read and revoked by a member through the website, and not by anyone else', async () => {
    const [owner, stranger] = [await signIn(), await signIn()]
    const key = await createKey('shared', owner)
    await call(key, '/catalogs')

    const usage = await api(`/api/v1/api-keys/${key.id}`, asSignedIn(owner))
    expect(usage.status).toBe(200)
    expectSchema(ApiKeyResponseSchema, usage.body)
    expect(usage.body.data.usage.requests).toBe(1)

    for (const [method, path] of [['GET', `/api-keys/${key.id}`], ['DELETE', `/api-keys/${key.id}`]]) {
      const { status, body } = await api(`/api/v1${path}`, asSignedIn(stranger, { method }))
      expect(status, `${method} ${path}`).toBe(403)
      expectSchema(ForbiddenSchema, body)
    }
    expect((await api('/api/v1/catalogs', withKey(key))).status).toBe(200)

    const revoked = await api(`/api/v1/api-keys/${key.id}`, asSignedIn(owner, { method: 'DELETE' }))
    expect(revoked.status).toBe(200)
    expect((await api('/api/v1/catalogs', withKey(key))).status).toBe(401)
  })
})

describeWithDatabase('a session', () => {
  it('is refused with 401 sign_in_required when it is unknown, badly signed, expired or signed out', async () => {
    const session = await signIn()
    const unknown = { cookie: encodeURIComponent(`${'0'.repeat(32)}.${'A'.repeat(43)}=`) }
    const badlySigned = { cookie: encodeURIComponent(`${session.token}.${'A'.repeat(43)}=`) }
    for (const [label, s] of [['unknown', unknown], ['badly signed', badlySigned]] as const) {
      const { status, body } = await api('/api/v1/api-keys', asSignedIn(s))
      expect(status, label).toBe(401)
      expectSchema(SignInRequiredSchema, body)
    }
    expect((await api('/api/v1/api-keys', asSignedIn(session))).status).toBe(200)

    await database()`update auth_session set expires_at = now() - interval '1 second' where token = ${session.token}`
    expect((await api('/api/v1/api-keys', asSignedIn(session))).status).toBe(401)

    const other = await signIn()
    await database()`delete from auth_session where token = ${other.token}`
    const { status, body } = await api('/api/v1/api-keys', asSignedIn(other))
    expect(status).toBe(401)
    expectSchema(SignInRequiredSchema, body)
  })
})

describeWithDatabase('using a key', () => {
  it('records each data request made with it, and not the key routes', async () => {
    const key = await createKey()
    expect(await call(key, '/catalogs')).toBe(200)
    expect(await call(key, '/catalogs/no-such-catalog')).toBe(404)
    expect(await call(key, '/sky/cone?ra=10&dec=10&radius=1%20arcmin')).toBe(200)
    expect(await call(key, '/catalogs')).toBe(200)

    // Reading the key's own usage isn't recorded.
    const { body } = await api(`/api/v1/api-keys/${key.id}`, withKey(key))
    await api(`/api/v1/api-keys/${key.id}`, withKey(key))
    expectSchema(ApiKeyResponseSchema, body)
    expect(body.data.usage.requests).toBe(await recordedCount(key))
    expect(body.data.usage.requests).toBe(4)
    expect(body.data.usage.routes.map((r: any) => [r.method, r.route, r.requests])).toEqual([
      ['GET', '/catalogs', 2],
      ['GET', '/catalogs/{id}', 1],
      ['GET', '/sky/cone', 1],
    ])

    const [{ first, last }] = await database()<{ first: Date; last: Date }[]>`
      select min(first_at) as first, max(last_at) as last from api_usage_daily where api_key_id = ${key.id}`
    expect(body.data.usage.first_request_at).toBe(first.toISOString())
    expect(body.data.usage.last_request_at).toBe(last.toISOString())
  })

  it('records refused requests too, with their status', async () => {
    const key = await createKey()
    expect(await call(key, '/catalogs?nope=1')).toBe(400)
    const rows = await database()`
      select route, status, requests::int as requests from api_usage_daily where api_key_id = ${key.id}`
    expect(rows).toEqual([{ route: '/catalogs', status: 400, requests: 1 }])
  })

  it('refuses a well-formed key that Arcosmos never issued', async () => {
    const { status, body } = await api('/api/v1/catalogs', withKey({ secret: generateKey() }))
    expect(status).toBe(401)
    expectSchema(InvalidApiKeySchema, body)
  })

  it('can\'t create or list keys with it', async () => {
    const key = await createKey()
    for (const init of [{ method: 'GET' }, { method: 'POST' }]) {
      const { status, body } = await api('/api/v1/api-keys', withKey(key, init))
      expect(status, init.method).toBe(403)
      expectSchema(ForbiddenSchema, body)
    }
  })
})

describeWithDatabase('an address that sends too many keys that don\'t work', () => {
  it('gets a 429 for more of them, while every good key sent from it works', async () => {
    const over = { RL_BAD_KEYS: fakeLimiter(false) }
    const from = (secret: string) => withKey({ secret }, { headers: { 'cf-connecting-ip': '198.51.100.77' } })
    const status = async (secret: string) => (await apiWithBindings('/api/v1/catalogs', from(secret), over)).response.status

    // One made before keys were tagged, never sent before from anywhere.
    const older = await createKey()
    const untagged = generateKey()
    await database()`update api_keys set secret_sha256 = ${await keyDigest(untagged)} where id = ${older.id}`

    expect(await status(generateKey())).toBe(401)
    expect(await status(generateKey())).toBe(429)
    // The list of older keys is read by now, so a key made since isn't on it.
    const fresh = await createKey()
    expect(await isTagged(fresh.secret, env.BETTER_AUTH_SECRET!)).toBe(true)
    expect(await status(fresh.secret)).toBe(200)
    expect(await status(untagged)).toBe(200)
    expect(await status(CLIENT_KEY.secret)).toBe(200)
    expect(await status(generateKey())).toBe(429)
  })
})

describeWithDatabase('one key and another', () => {
  it('lets a key read and revoke only itself', async () => {
    const session = await signIn()
    const [a, b] = [await createKey('a', session), await createKey('b', session)]
    for (const [method, path] of [['GET', `/api-keys/${a.id}`], ['DELETE', `/api-keys/${a.id}`]]) {
      const { status, body } = await api(`/api/v1${path}`, withKey(b, { method }))
      expect(status, `${method} ${path}`).toBe(403)
      expectSchema(ForbiddenSchema, body)
    }
    // The same 403 for an id no key has, so ids can't be probed.
    const { status } = await api(`/api/v1/api-keys/${crypto.randomUUID()}`, withKey(b))
    expect(status).toBe(403)
    // A still works.
    expect((await api('/api/v1/catalogs', withKey(a))).status).toBe(200)
  })
})

describeWithDatabase('revoking a key', () => {
  it('refuses the key everywhere from then on, and keeps its usage', async () => {
    const key = await createKey()
    await call(key, '/catalogs')

    const { status, body } = await api(`/api/v1/api-keys/${key.id}`, withKey(key, { method: 'DELETE' }))
    expect(status).toBe(200)
    expectSchema(RevokedApiKeyResponseSchema, body)
    expect(body.data.revoked_at).not.toBeNull()

    for (const path of ['/catalogs', `/api-keys/${key.id}`]) {
      const refused = await api(`/api/v1${path}`, withKey(key))
      expect(refused.status, path).toBe(401)
      expectSchema(InvalidApiKeySchema, refused.body)
      expect(refused.body.error.message).toMatch(/revoked/)
    }
    expect(await recordedCount(key)).toBe(1)
  })
})
