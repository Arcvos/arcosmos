// API keys: creating one, using it, reading what it was used for, and revoking it. Writes
// to the loaded database; every key the tests create, and its requests, is deleted after.
import { exports } from 'cloudflare:workers'
import { afterAll, expect, it, vi } from 'vitest'
import {
  ApiKeyResponseSchema, ApiRequestsResponseSchema, NewApiKeyResponseSchema, RevokedApiKeyResponseSchema,
} from '../../src/v1/api-keys-schemas.ts'
import { KEY_PATTERN, generateKey, keyDigest } from '../../src/v1/keys.ts'
import { ForbiddenSchema, InvalidApiKeySchema, InvalidRequestSchema } from '../../src/v1/schemas.ts'
import { allPages, api, closeDatabase, database, describeWithDatabase, expectSchema, postJson } from '../helpers.ts'

interface Key {
  id: string
  secret: string
}

const created: string[] = []

afterAll(async () => {
  if (created.length) {
    const sql = database()
    await sql`delete from api_requests where api_key_id in ${sql(created)}`
    await sql`delete from api_keys where id in ${sql(created)}`
  }
  await closeDatabase()
})

async function createKey(name = 'Integration test'): Promise<Key> {
  const { status, body } = await postJson('/api/v1/api-keys', { name })
  expect(status, JSON.stringify(body)).toBe(201)
  created.push(body.data.id)
  return body.data
}

function withKey(key: Key, init: RequestInit = {}): RequestInit {
  return { ...init, headers: { ...init.headers, authorization: `Bearer ${key.secret}` } }
}

/** How many requests the database holds for a key. */
async function recordedCount(key: Key): Promise<number> {
  const [{ n }] = await database()<{ n: number }[]>`select count(*)::int as n from api_requests where api_key_id = ${key.id}`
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
    const response = await exports.default.fetch(new Request('https://api.test/api/v1/api-keys', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '  Thesis pipeline ' }),
    }))
    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json<any>()
    created.push(body.data.id)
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

  it('needs no body', async () => {
    const { status, body } = await api('/api/v1/api-keys', { method: 'POST' })
    expect(status).toBe(201)
    created.push(body.data.id)
    expect(body.data.name).toBeNull()
  })

  it('starts with no usage', async () => {
    const key = await createKey()
    const { status, body } = await api(`/api/v1/api-keys/${key.id}`, withKey(key))
    expect(status).toBe(200)
    expectSchema(ApiKeyResponseSchema, body)
    expect(body.data.usage).toEqual({ requests: 0, first_request_at: null, last_request_at: null, routes: [] })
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
    await api(`/api/v1/api-keys/${key.id}/requests`, withKey(key))
    expectSchema(ApiKeyResponseSchema, body)
    expect(body.data.usage.requests).toBe(await recordedCount(key))
    expect(body.data.usage.requests).toBe(4)
    expect(body.data.usage.routes.map((r: any) => [r.method, r.route, r.requests])).toEqual([
      ['GET', '/catalogs', 2],
      ['GET', '/catalogs/{id}', 1],
      ['GET', '/sky/cone', 1],
    ])

    const log = await api(`/api/v1/api-keys/${key.id}/requests`, withKey(key))
    expectSchema(ApiRequestsResponseSchema, log.body)
    expect(log.body.data.map((r: any) => [r.path, r.status])).toEqual([
      ['/catalogs', 200],
      ['/sky/cone?ra=10&dec=10&radius=1%20arcmin', 200],
      ['/catalogs/no-such-catalog', 404],
      ['/catalogs', 200],
    ])
    expect(log.body.metadata.page).toEqual({ limit: 50, total: 4, next_cursor: null })
    expect(body.data.usage.last_request_at).toBe(log.body.data[0].requested_at)
    expect(body.data.usage.first_request_at).toBe(log.body.data.at(-1).requested_at)
  })

  it('records refused requests too, with their status', async () => {
    const key = await createKey()
    expect(await call(key, '/catalogs?nope=1')).toBe(400)
    const { body } = await api(`/api/v1/api-keys/${key.id}/requests`, withKey(key))
    expect(body.data.map((r: any) => [r.route, r.path, r.status])).toEqual([['/catalogs', '/catalogs?nope=1', 400]])
  })

  it('pages the request log as one large page would', async () => {
    const key = await createKey()
    for (let i = 0; i < 5; i++) await call(key, '/catalogs')
    const all = await api(`/api/v1/api-keys/${key.id}/requests?limit=100`, withKey(key))
    const paged = await allPages(`/api/v1/api-keys/${key.id}/requests?limit=2`, 10, withKey(key))
    expect(paged.items).toEqual(all.body.data)
    expect(paged.pages).toBe(3)
    expect(new Set(paged.totals)).toEqual(new Set([await recordedCount(key)]))
  })

  it('still answers requests without a key', async () => {
    const { status } = await api('/api/v1/catalogs')
    expect(status).toBe(200)
  })

  it('refuses a well-formed key that Arcosmos never issued', async () => {
    const { status, body } = await api('/api/v1/catalogs', withKey({ id: '', secret: generateKey() }))
    expect(status).toBe(401)
    expectSchema(InvalidApiKeySchema, body)
  })
})

describeWithDatabase('one key and another', () => {
  it('lets a key read and revoke only itself', async () => {
    const [a, b] = [await createKey('a'), await createKey('b')]
    for (const [method, path] of [['GET', `/api-keys/${a.id}`], ['GET', `/api-keys/${a.id}/requests`], ['DELETE', `/api-keys/${a.id}`]]) {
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

  it('refuses one key\'s cursor on another key\'s log', async () => {
    const [a, b] = [await createKey('a'), await createKey('b')]
    await call(a, '/catalogs')
    await call(a, '/catalogs')
    const { body } = await api(`/api/v1/api-keys/${a.id}/requests?limit=1`, withKey(a))
    const cursor = body.metadata.page.next_cursor
    expect(cursor).toBeTruthy()
    const other = await api(`/api/v1/api-keys/${b.id}/requests?cursor=${encodeURIComponent(cursor)}`, withKey(b))
    expect(other.status).toBe(400)
    expectSchema(InvalidRequestSchema, other.body)
  })
})

describeWithDatabase('revoking a key', () => {
  it('refuses the key everywhere from then on, and keeps its requests', async () => {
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
