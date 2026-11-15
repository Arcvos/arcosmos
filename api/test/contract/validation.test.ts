// Requests rejected before any database work: validation, unknown parameters, bodies.
// Every rejection must use the API's error shape. Needs no database.
import { describe, expect, it } from 'vitest'
import { InvalidRequestSchema, UnsupportedMediaTypeSchema } from '../../src/v1/schemas.ts'
import { api, expectSchema, postJson } from '../helpers.ts'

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
    ['a bare planet radius', '/exoplanets?radius_max=2'],
    ['a limit of zero', `/sky/cone?ra=10&dec=10&radius=${enc('1 arcmin')}&limit=0`],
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
})

describe('unknown routes', () => {
  it('answers JSON 404 under /api/', async () => {
    const { status, body } = await api('/api/v1/nope')
    expect(status).toBe(404)
    expect(body.error.code).toBe('not_found')
  })
})
