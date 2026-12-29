// Who may call what: every route needs a key, first-party keys may do a little more, and
// each key or visitor has a rate limit. Rate limiters are replaced by fakes here, so the
// limits are tested without making hundreds of requests. Needs no database: without one,
// test/setup.ts lets the fixture keys through.
import { env, exports } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import { SignInRequiredSchema } from '../../src/v1/api-keys-schemas.ts'
import {
  ApiKeyRequiredSchema, ForbiddenSchema, InvalidRequestSchema, RateLimitedSchema,
} from '../../src/v1/schemas.ts'
import { generateKey, issueKey } from '../../src/v1/keys.ts'
import { CLIENT_KEY, FIXTURE_KEYS, TEST_ACCOUNT_ID, TEST_KEY } from '../fixture-keys.ts'
import { api, apiWithBindings, apiWithoutKey, expectSchema, fakeLimiter, postJson, withKey } from '../helpers.ts'
import { mcpInit } from '../mcp.ts'

/** A path that matches no route: answered 404 once the key and its rate limit have passed. */
const NO_ROUTE = '/api/v1/no-such-route'

/** The routes only the website may call, for someone signed in. */
const SIGNED_IN_ROUTES = [['GET', '/api-keys'], ['POST', '/api-keys']]

/** The routes that act for an account: the website calls them for someone signed in. */
const ACCOUNT_ROUTES = [...SIGNED_IN_ROUTES, ['GET', '/account']]

describe('a request without a key', () => {
  let operations: { method: string; path: string }[]

  beforeAll(async () => {
    const { body } = await api('/api/v1/openapi.json')
    operations = Object.entries(body.paths).flatMap(([path, ops]: [string, any]) =>
      Object.keys(ops).map((method) => ({ method: method.toUpperCase(), path })))
  })

  it('is refused on every documented route with 401 api_key_required', async () => {
    expect(operations.length).toBeGreaterThan(20)
    for (const { method, path } of operations) {
      // Any value will do for a path parameter: the key is checked before anything else.
      const url = `/api/v1${path.replace(/\{[^}]+\}/g, 'Vega')}`
      const response = await exports.default.fetch(new Request(`https://api.test${url}`, { method }))
      expect(response.status, `${method} ${path}`).toBe(401)
      expect(response.headers.get('www-authenticate'), `${method} ${path}`).toBe('Bearer')
      expectSchema(ApiKeyRequiredSchema, await response.json())
    }
  })

  it('is refused on a path no route matches, too', async () => {
    const { status, body } = await apiWithoutKey(NO_ROUTE)
    expect(status).toBe(401)
    expectSchema(ApiKeyRequiredSchema, body)
  })

  it('may read the OpenAPI document and the reference page', async () => {
    const doc = await apiWithoutKey('/api/v1/openapi.json')
    expect(doc.status).toBe(200)
    expect(doc.body.openapi).toBe('3.1.0')
    const page = await exports.default.fetch(new Request('https://api.test/api/v1/docs'))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('/api/v1/openapi.json')
  })

  it('gets a CORS preflight answer, so browsers can send the key', async () => {
    const response = await exports.default.fetch(new Request('https://api.test/api/v1/catalogs', {
      method: 'OPTIONS',
      headers: { origin: 'https://example.org', 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' },
    }))
    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(response.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('authorization')
  })

  it('lets browsers read the quota headers and Retry-After', async () => {
    const response = await exports.default.fetch(new Request('https://api.test/api/v1/openapi.json', {
      headers: { origin: 'https://example.org' },
    }))
    const exposed = response.headers.get('access-control-expose-headers')?.toLowerCase().split(/\s*,\s*/) ?? []
    expect(exposed).toEqual(expect.arrayContaining(['x-quota-limit', 'x-quota-remaining', 'x-quota-reset', 'retry-after']))
  })
})

describe('creating a key', () => {
  it('is refused without a key with 401', async () => {
    const { status, body } = await apiWithoutKey('/api/v1/api-keys', { method: 'POST' })
    expect(status).toBe(401)
    expectSchema(ApiKeyRequiredSchema, body)
  })

  it('is refused to an ordinary key with 403, before its body is read', async () => {
    for (const payload of [{ name: 'Mine' }, { name: '' }]) {
      const { status, body } = await postJson('/api/v1/api-keys', payload)
      expect(status, JSON.stringify(payload)).toBe(403)
      expectSchema(ForbiddenSchema, body)
    }
  })

  it('is refused to an ordinary key with 403 even when it names a session, which only first-party keys may', async () => {
    const init = { headers: { 'x-arcosmos-session': 'abc.def' } }
    for (const [method, path] of SIGNED_IN_ROUTES) {
      const { status, body } = await api(`/api/v1${path}`, { ...init, method })
      expect(status, `${method} ${path}`).toBe(403)
      expectSchema(ForbiddenSchema, body)
    }
  })
})

describe('the website managing an account', () => {
  it('is refused with 401 sign_in_required, and no Bearer challenge, for a visitor who isn\'t signed in', async () => {
    for (const [method, path] of ACCOUNT_ROUTES) {
      const response = await exports.default.fetch(new Request(`https://api.test/api/v1${path}`, withKey(CLIENT_KEY, { method })))
      expect(response.status, `${method} ${path}`).toBe(401)
      expect(response.headers.get('www-authenticate'), `${method} ${path}`).toBeNull()
      expectSchema(SignInRequiredSchema, await response.json())
    }
  })

  it('is refused with 400 when the session it names isn\'t a cookie value', async () => {
    for (const value of ['a;b=c', 'a b', 'x'.repeat(513)]) {
      const { status, body } = await api('/api/v1/api-keys', withKey(CLIENT_KEY, { headers: { 'x-arcosmos-session': value } }))
      expect(status, value).toBe(400)
      expectSchema(InvalidRequestSchema, body)
      expect(body.error.details).toMatchObject({ target: 'header', issues: [{ path: 'x-arcosmos-session' }] })
    }
  })
})

describe('sign-in', () => {
  it('is answered only for the site\'s origin and the labs\', never as the API', async () => {
    const response = await exports.default.fetch(new Request('https://api.test/auth/get-session'))
    expect(response.status).toBe(404)
    // The labs' host is labs. before the site's (src/auth.ts, labsOrigin), and no other.
    for (const origin of ['https://other.arcosmos.test', 'https://labs.labs.arcosmos.test', 'https://labs.api.test']) {
      const other = await exports.default.fetch(new Request(`${origin}/auth/get-session`))
      expect(other.status, origin).toBe(404)
    }
  })
})

describe('rate limits', () => {
  it('answer 429 rate_limited with Retry-After once an account is over its limit', async () => {
    const limiter = fakeLimiter(false)
    const { response, body } = await apiWithBindings(NO_ROUTE, withKey(TEST_KEY), { RL_FREE: limiter })
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('10')
    expectSchema(RateLimitedSchema, body)
    expect(limiter.keys).toEqual([TEST_ACCOUNT_ID])
  })

  it('count an ordinary key by its account, on its plan\'s tier, ignoring the headers only first-party keys may send', async () => {
    const [key, visitor] = [fakeLimiter(true), fakeLimiter(true)]
    const init = withKey(TEST_KEY, { headers: { 'x-arcosmos-visitor': 'not an address', 'x-arcosmos-app': 'NOT A LABEL' } })
    const { response } = await apiWithBindings(NO_ROUTE, init, { RL_FREE: key, RL_VISITOR: visitor })
    expect(response.status).toBe(404)
    expect(key.keys).toEqual([TEST_ACCOUNT_ID])
    expect(visitor.keys).toEqual([])
  })

  it('count each visitor of a first-party client apart, an IPv6 visitor by its /64', async () => {
    const cases: [string | undefined, string][] = [
      ['203.0.113.7', `${CLIENT_KEY.id}:203.0.113.7`],
      ['2001:db8:1:2:aaaa:bbbb:cccc:dddd', `${CLIENT_KEY.id}:2001:db8:1:2::/64`],
      ['2001:db8:1:2::1', `${CLIENT_KEY.id}:2001:db8:1:2::/64`],
      [undefined, CLIENT_KEY.id],
    ]
    for (const [address, bucket] of cases) {
      const [key, visitor] = [fakeLimiter(true), fakeLimiter(true)]
      const headers: Record<string, string> = address ? { 'x-arcosmos-visitor': address } : {}
      const { response } = await apiWithBindings(NO_ROUTE, withKey(CLIENT_KEY, { headers }), { RL_FREE: key, RL_VISITOR: visitor })
      expect(response.status, address).toBe(404)
      expect(visitor.keys, address).toEqual([bucket])
      expect(key.keys, address).toEqual([])
    }
  })

  it('count a site visitor\'s data requests the cache doesn\'t answer, and refuse them once over, with a minute\'s Retry-After', async () => {
    const visitor = { 'x-arcosmos-visitor': '203.0.113.8' }
    // A POST is never cached, nor is an object no other request names.
    const requests: [string, RequestInit][] = [
      ['/api/v1/objects/resolve', { method: 'POST', headers: { ...visitor, 'content-type': 'application/json' }, body: JSON.stringify({ identifiers: ['Sirius'] }) }],
      [`/api/v1/objects/${crypto.randomUUID()}`, { headers: visitor }],
    ]
    for (const [path, init] of requests) {
      const counting = fakeLimiter(true)
      const { response } = await apiWithBindings(path, withKey(CLIENT_KEY, init), { RL_UNCACHED: counting })
      expect(response.status, path).not.toBe(429)
      expect(counting.keys, path).toEqual([`${CLIENT_KEY.id}:203.0.113.8`])

      const refusing = fakeLimiter(false)
      const { response: refused, body } = await apiWithBindings(path, withKey(CLIENT_KEY, init), { RL_UNCACHED: refusing })
      expect(refused.status, path).toBe(429)
      expect(refused.headers.get('retry-after'), path).toBe('60')
      expectSchema(RateLimitedSchema, body)
    }
  })

  it('leave the database limit to a customer\'s plan, and to data routes', async () => {
    const refusing = fakeLimiter(false)
    const customer = await apiWithBindings(`/api/v1/objects/${crypto.randomUUID()}`, withKey(TEST_KEY), { RL_UNCACHED: refusing })
    expect(customer.response.status).not.toBe(429)
    const unrouted = await apiWithBindings(NO_ROUTE, withKey(CLIENT_KEY), { RL_UNCACHED: refusing })
    expect(unrouted.response.status).toBe(404)
    const account = await apiWithBindings('/api/v1/account', withKey(CLIENT_KEY), { RL_UNCACHED: refusing })
    expect(account.response.status).toBe(401)
    expect(refusing.keys).toEqual([])
  })

  it('refuse a first-party request that names its visitor or app badly, with 400', async () => {
    for (const [header, value] of [['x-arcosmos-visitor', '300.1.1.1'], ['x-arcosmos-app', 'Lookup!']]) {
      const { response, body } = await apiWithBindings(NO_ROUTE, withKey(CLIENT_KEY, { headers: { [header]: value } }), {})
      expect(response.status, header).toBe(400)
      expectSchema(InvalidRequestSchema, body)
      expect(body.error.details).toMatchObject({ target: 'header', issues: [{ path: header }] })
    }
  })
})

describe('keys that don\'t work', () => {
  /** Requests from an address of their own, as Cloudflare names it. */
  const from = (address: string, secret: string, init: RequestInit = {}) =>
    withKey({ secret }, { ...init, headers: { ...init.headers as Record<string, string>, 'cf-connecting-ip': address } })

  it('are counted by address, once each, and a good key never is', async () => {
    const limiter = fakeLimiter(true)
    const bad = generateKey()
    for (let i = 0; i < 3; i++) {
      const { response, body } = await apiWithBindings(NO_ROUTE, from('2001:db8:9:1::5', bad), { RL_BAD_KEYS: limiter })
      expect(response.status).toBe(401)
      expect(body.error.code).toBe('invalid_api_key')
    }
    // Remembered as refused, the same key is neither looked up nor counted again.
    expect(limiter.keys).toEqual(['2001:db8:9:1::/64'])
    expect((await apiWithBindings(NO_ROUTE, from('2001:db8:9:1::5', TEST_KEY.secret), { RL_BAD_KEYS: limiter })).response.status).toBe(404)
    expect(limiter.keys).toHaveLength(1)
  })

  it('are refused with 429 once an address sends too many, and good keys sent from it still work', async () => {
    const address = '203.0.113.90'
    const over = fakeLimiter(false)
    expect((await apiWithBindings(NO_ROUTE, from(address, generateKey()), { RL_BAD_KEYS: over })).response.status).toBe(401)

    const { response, body } = await apiWithBindings(NO_ROUTE, from(address, generateKey()), { RL_BAD_KEYS: over })
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('60')
    expectSchema(RateLimitedSchema, body)
    // Not looked up, so not counted: only the first was.
    expect(over.keys).toEqual([address])

    // A key without a tag, known from the list, and the website's.
    for (const key of FIXTURE_KEYS) {
      expect((await apiWithBindings(NO_ROUTE, from(address, key.secret), { RL_BAD_KEYS: over })).response.status).toBe(404)
    }
    // A key the API made a moment ago is still looked up (and here, isn't in the database).
    const fresh = await issueKey(env.BETTER_AUTH_SECRET!)
    expect((await apiWithBindings(NO_ROUTE, from(address, fresh), { RL_BAD_KEYS: over })).response.status).toBe(401)
    // Elsewhere, an invented key is answered as before.
    expect((await apiWithBindings(NO_ROUTE, from('203.0.113.91', generateKey()), { RL_BAD_KEYS: over })).response.status).toBe(401)
  })

  it('aren\'t counted or limited without an address, as over the website\'s service binding', async () => {
    const over = fakeLimiter(false)
    for (let i = 0; i < 3; i++) {
      expect((await apiWithBindings(NO_ROUTE, withKey({ secret: generateKey() }), { RL_BAD_KEYS: over })).response.status).toBe(401)
    }
    expect(over.keys).toEqual([])
  })

  it('are counted by address through /mcp too', async () => {
    const limiter = fakeLimiter(true)
    const init = mcpInit('tools/call', { name: 'get_object', arguments: { identifier: 'Sirius' } },
      { authorization: `Bearer ${generateKey()}`, 'cf-connecting-ip': '203.0.113.92' })
    const { body } = await apiWithBindings('/mcp', init, { RL_BAD_KEYS: limiter })
    expect(body.result.isError).toBe(true)
    expect(limiter.keys).toEqual(['203.0.113.92'])
  })
})
