// Requests rejected before any data is read: validation, unknown parameters, bodies,
// missing and malformed API keys. Every rejection must use the API's error shape. Needs
// no database: without one, test/setup.ts lets the fixture keys through.
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import {
  ApiKeyRequiredSchema, InvalidApiKeySchema, InvalidRequestSchema, UnsupportedMediaTypeSchema,
} from '../../src/v1/schemas.ts'
import { CLIENT_KEY } from '../fixture-keys.ts'
import { api, apiWithoutKey, expectSchema, postJson, withKey } from '../helpers.ts'

const enc = encodeURIComponent

describe('request validation', () => {
  it.each([
    ['an unknown query parameter', '/objects/Vega?foo=1'],
    ['a typo in a parameter name', `/exoplanets?distnce_max=${enc('50 ly')}`],
    ['a blank identifier', '/objects/%20%20'],
    ['an identifier with a control character', '/objects/a%01b'],
    ['an over-long identifier', `/objects/${'x'.repeat(201)}`],
    ['a bare number for a distance', '/objects/Sun/nearby?radius=10'],
    ['a radius beyond the cap', `/objects/Sun/nearby?radius=${enc('500 pc')}`],
    ['has_planets=false', `/objects/Sun/nearby?radius=${enc('5 pc')}&has_planets=false`],
    ['a blank cursor', `/objects/Sun/nearby?radius=${enc('5 pc')}&cursor=`],
    ['a blank cursor on another paged route', '/objects/Pleiades/members?cursor='],
    ['a missing cone radius', '/sky/cone?ra=10&dec=10'],
    ['a cone radius without a unit', '/sky/cone?ra=10&dec=10&radius=5'],
    ['a cone radius beyond 1 deg', `/sky/cone?ra=10&dec=10&radius=${enc('2 deg')}`],
    ['a blank ra', `/sky/cone?ra=&dec=10&radius=${enc('1 arcmin')}`],
    ['a declination past the pole', `/sky/cone?ra=10&dec=95&radius=${enc('1 arcmin')}`],
    ['a unit in the wrong case', `/sky/cone?ra=10&dec=10&radius=${enc('1 ARCMIN')}`],
    ['a bare magnitude', '/stars?g_mag_max=6'],
    ['a bare Hipparcos magnitude', '/stars/bright?hp_mag_max=3'],
    ['a cursor this API did not issue', '/stars/bright?cursor=abc'],
    ['a bare planet radius', '/exoplanets?radius_max=2'],
    ['a bare host distance', '/exoplanets?host_distance_max=10'],
    ['a host distance range upside down', `/exoplanets?host_distance_min=${enc('20 pc')}&host_distance_max=${enc('10 pc')}`],
    ['a limit of zero', `/sky/cone?ra=10&dec=10&radius=${enc('1 arcmin')}&limit=0`],
    ['a Gaia cone without a radius', '/catalogs/gaia-dr3/cone?ra=10&dec=10'],
    ['a Gaia cone beyond 1 deg', `/catalogs/gaia-dr3/cone?ra=10&dec=10&radius=${enc('61 arcmin')}`],
    ['a Gaia cone limit over 1000', `/catalogs/gaia-dr3/cone?ra=10&dec=10&radius=${enc('1 arcmin')}&limit=1001`],
    ['a bare parallax', `/catalogs/gaia-dr3/cone?ra=10&dec=10&radius=${enc('1 arcmin')}&parallax_min=1`],
    ['a parallax over error with a unit', `/catalogs/gaia-dr3/cone?ra=10&dec=10&radius=${enc('1 arcmin')}&parallax_over_error_min=${enc('5 mas')}`],
    ['a filter the Gaia cone doesn\'t take', `/catalogs/gaia-dr3/cone?ra=10&dec=10&radius=${enc('1 arcmin')}&ruwe_max=1.4`],
  ])('rejects %s with 400 invalid_request', async (_, path) => {
    const { status, body } = await api(`/api/v1${path}`)
    expect(status, JSON.stringify(body)).toBe(400)
    expect(body.error.code).toBe('invalid_request')
    expectSchema(InvalidRequestSchema, body)
  })

  it('names the parameters a route takes when it rejects an unknown one', async () => {
    const { body } = await api('/api/v1/sky/cone?ra=10&dec=10&radius=1%20arcmin&radus=2')
    expect(body.error.message).toContain('radus')
    expect(body.error.message).toContain('ra, dec, radius, limit, cursor')
  })
})

describe('request bodies', () => {
  it('rejects malformed JSON with 400', async () => {
    const { status, body } = await api('/api/v1/objects/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"identifiers": [',
    })
    expect(status).toBe(400)
    expectSchema(InvalidRequestSchema, body)
  })

  it('rejects a body that is not JSON with 415', async () => {
    const { status, body } = await api('/api/v1/objects/resolve', {
      method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'Vega',
    })
    expect(status).toBe(415)
    expectSchema(UnsupportedMediaTypeSchema, body)
  })

  it.each([
    ['an empty list', { identifiers: [] }],
    ['more than 100 identifiers', { identifiers: Array(101).fill('Vega') }],
    ['a bare list', ['Vega']],
  ])('rejects %s with 400', async (_, payload) => {
    const { status, body } = await postJson('/api/v1/objects/resolve', payload)
    expect(status).toBe(400)
    expectSchema(InvalidRequestSchema, body)
  })

  // Cross-match: the request's shape is checked here; a coordinate or epoch out of range is
  // the position's own `invalid` status (integration/match.test.ts).
  const position = { ra: 10, dec: 20 }
  it.each([
    ['no positions', { positions: [], radius: '2 arcsec' }, 'positions'],
    ['more than 100 positions', { positions: Array(101).fill(position), radius: '2 arcsec' }, 'positions'],
    ['no radius', { positions: [position] }, 'radius'],
    ['a radius without a unit', { positions: [position], radius: '2' }, 'radius'],
    ['a radius over 60 arcsec', { positions: [position], radius: '61 arcsec' }, 'radius'],
    ['a zero radius', { positions: [position], radius: '0 arcsec' }, 'radius'],
    ['a limit over 50', { positions: [position], radius: '2 arcsec', limit: 51 }, 'limit'],
    ['a coordinate as text', { positions: [{ ra: '10', dec: 20 }], radius: '2 arcsec' }, 'positions.0.ra'],
  ])('rejects a cross-match with %s with 400', async (_, payload, path) => {
    const { status, body } = await postJson('/api/v1/sky/match', payload)
    expect(status).toBe(400)
    expectSchema(InvalidRequestSchema, body)
    expect(body.error.details.issues.map((i: { path: string }) => i.path)).toContain(path)
  })
})

describe('API keys', () => {
  const id = '0b5e6c1e-4f7a-4d2b-9a43-6f1e2d8c9b10'

  // Refused from the header alone, before the database is read.
  it.each([
    ['"Bearer" alone', 'Bearer'],
    ['another scheme', 'Basic dXNlcjpwYXNz'],
    ['a key that is not an Arcosmos key', 'Bearer sk_live_123'],
    ['"Bearer undefined"', 'Bearer undefined'],
  ])('refuses %s with 401 invalid_api_key, on any route', async (_, authorization) => {
    for (const path of ['/catalogs', '/objects/Vega', `/api-keys/${id}`]) {
      const response = await exports.default.fetch(new Request(`https://api.test/api/v1${path}`, { headers: { authorization } }))
      expect(response.status, path).toBe(401)
      expect(response.headers.get('www-authenticate')).toBe('Bearer')
      expectSchema(InvalidApiKeySchema, await response.json())
    }
  })

  it.each([
    ['GET', `/api-keys/${id}`],
    ['DELETE', `/api-keys/${id}`],
  ])('answers %s %s without a key with 401 api_key_required', async (method, path) => {
    const { status, body } = await apiWithoutKey(`/api/v1${path}`, { method })
    expect(status).toBe(401)
    expectSchema(ApiKeyRequiredSchema, body)
  })

  it.each([
    ['a blank name', { name: '  ' }],
    ['an over-long name', { name: 'x'.repeat(101) }],
    ['a name with a control character', { name: 'a\u0001b' }],
    ['a field the route does not take', { nam: 'Thesis' }],
    ['a name that is not a string', { name: 42 }],
  ])('refuses to create a key with %s', async (_, payload) => {
    // The website, for someone signed in. The body is checked before the session is.
    const signedIn = withKey(CLIENT_KEY, { headers: { 'x-arcosmos-session': 'token.signature' } })
    const { status, body } = await postJson('/api/v1/api-keys', payload, signedIn)
    expect(status, JSON.stringify(body)).toBe(400)
    expectSchema(InvalidRequestSchema, body)
  })

  it('refuses a key id that is not a UUID with 400', async () => {
    const { status, body } = await api('/api/v1/api-keys/abc')
    expect(status).toBe(400)
    expectSchema(InvalidRequestSchema, body)
  })
})

describe('unknown routes', () => {
  it('answers JSON 404 under /api/', async () => {
    const { status, body } = await api('/api/v1/nope')
    expect(status).toBe(404)
    expect(body.error.code).toBe('not_found')
  })
})
