import { q } from '@arcosmos/astronomy'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Arcosmos, ArcosmosError, ConnectionError, Paged } from '../src/index.ts'
import { TEST_KEY, error, fakeClient, page, rejection } from './fake.ts'

const BASE = 'https://api.test/api/v1'

describe('requests', () => {
  it('sends the key and asks for JSON', async () => {
    const { astro, sent } = fakeClient([{ json: { data: {} } }])
    await astro.objects.get('Vega')
    expect(sent).toEqual([{
      url: `${BASE}/objects/Vega`,
      method: 'GET',
      headers: { authorization: `Bearer ${TEST_KEY}`, accept: 'application/json' },
      body: undefined,
    }])
  })

  it('encodes path parameters', async () => {
    const { astro, sent } = fakeClient([{ json: {} }, { json: {} }, { json: {} }])
    await astro.objects.get('alf Cen A')
    await astro.objects.distance('V* MU Cep', '* mu. Cep')
    await astro.catalogs.record('gaia-dr3', '5853498713190525696')
    expect(sent.map((s) => s.url)).toEqual([
      `${BASE}/objects/alf%20Cen%20A`,
      `${BASE}/objects/V*%20MU%20Cep/distance/*%20mu.%20Cep`,
      `${BASE}/catalogs/gaia-dr3/records/5853498713190525696`,
    ])
  })

  it('writes the query as the API reads it', async () => {
    const { astro, sent } = fakeClient([{ json: page([], null) }])
    await astro.objects.nearby('Sun', { radius: '10 ly', has_planets: true, limit: 50 })
    expect(sent[0]!.url).toBe(`${BASE}/objects/Sun/nearby?radius=10%20ly&has_planets=true&limit=50`)
  })

  it('leaves out what is undefined', async () => {
    const { astro, sent } = fakeClient([{ json: page([], null) }])
    await astro.stars.search({ distance_max: '5 pc', g_mag_max: undefined })
    expect(sent[0]!.url).toBe(`${BASE}/stars?distance_max=5%20pc`)
  })

  it('writes numbers in full, never in exponent form', async () => {
    const { astro, sent } = fakeClient([{ json: page([], null) }])
    await astro.sky.cone({ ra: 1e-7, dec: -0.000001, radius: '1 arcsec' })
    expect(sent[0]!.url).toBe(`${BASE}/sky/cone?ra=0.0000001&dec=-0.000001&radius=1%20arcsec`)
  })

  it('joins lists with commas', async () => {
    const { astro, sent } = fakeClient([{ json: page([], null) }])
    await astro.exoplanets.search({ discovery_method: ['transit', 'radial_velocity'] })
    expect(sent[0]!.url).toBe(`${BASE}/exoplanets?discovery_method=transit%2Cradial_velocity`)
  })

  it('sends a quantity in its own unit when the parameter takes it, else converts it', async () => {
    const { astro, sent } = fakeClient([{ json: page([], null) }, { json: page([], null) }, { json: page([], null) }])
    await astro.objects.nearby('Sun', { radius: q(3, 'pc') })
    await astro.objects.nearby('Sun', { radius: q(0.01, 'kpc') })
    await astro.sky.cone({ ra: 10, dec: 20, radius: q(0.5, 'arcmin') })
    // Converted by @arcosmos/astronomy, with its floating-point rounding (9.999999999999998).
    const converted = `${q(0.01, 'kpc').valueIn('pc')} pc`
    expect(Number.parseFloat(converted)).toBeCloseTo(10, 12)
    expect(sent.map((s) => new URL(s.url).searchParams.get('radius'))).toEqual(['3 pc', converted, '0.5 arcmin'])
  })

  it('refuses a quantity with an uncertainty as a bound', async () => {
    const { astro, sent } = fakeClient([])
    const radius = q(3, 'pc', { sigma: 0.1 })
    await expect(astro.objects.nearby('Sun', { radius })).rejects.toThrow(/bound/)
    expect(sent).toHaveLength(0)
  })

  it('refuses a query parameter the route does not take', async () => {
    const { astro } = fakeClient([])
    // @ts-expect-error: not one of the route's parameters
    await expect(astro.stars.search({ distance_maximum: '5 pc' })).rejects.toThrow(/distance_maximum/)
  })

  it('posts a body as JSON', async () => {
    const { astro, sent } = fakeClient([{ json: { data: [], metadata: {} } }])
    await astro.objects.resolve({ identifiers: ['Vega', 'M 31'] })
    expect(sent[0]).toMatchObject({
      url: `${BASE}/objects/resolve`,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"identifiers":["Vega","M 31"]}',
    })
  })

  it('writes a match radius given as an angle', async () => {
    const { astro, sent } = fakeClient([{ json: {} }, { json: {} }])
    const positions = [{ ra: 10, dec: 20 }]
    await astro.sky.match({ positions, radius: q(2, 'arcsec') })
    await astro.sky.match({ positions, radius: q(1, 'mas'), limit: 3 })
    expect(sent.map((s) => JSON.parse(s.body!))).toEqual([
      { positions, radius: '2 arcsec' },
      { positions, radius: '0.001 arcsec', limit: 3 },
    ])
  })

  it('returns the Arrow stream as a Response', async () => {
    const { astro, sent } = fakeClient([{ text: 'ARROW1' }])
    const response = await astro.stars.all()
    expect(sent[0]!.headers.accept).toBe('application/vnd.apache.arrow.stream')
    expect(await response.text()).toBe('ARROW1')
  })

  it('reaches any operation by its id', async () => {
    const { astro, sent } = fakeClient([{ json: {} }])
    await astro.request('getType', { path: { otype: 'LP?' } })
    expect(sent[0]!.url).toBe(`${BASE}/types/LP%3F`)
  })
})

describe('keys', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('reads ARCOSMOS_API_KEY when none is given', async () => {
    vi.stubEnv('ARCOSMOS_API_KEY', 'arc_fromtheenvironment')
    const { astro, sent } = fakeClient([{ json: {} }], { apiKey: undefined })
    await astro.account.get()
    expect(sent[0]!.headers.authorization).toBe('Bearer arc_fromtheenvironment')
  })

  it('needs one', () => {
    vi.stubEnv('ARCOSMOS_API_KEY', '')
    expect(() => new Arcosmos()).toThrow(/API key/)
  })
})

describe('errors', () => {
  it('throws the API error with its code and details', async () => {
    const candidates = [{ id: 'a', canonical_name: 'tau CMa' }, { id: 'b', canonical_name: 'NGC 2362' }]
    const { astro } = fakeClient([{ status: 300, json: error('ambiguous_identifier', 'Ambiguous', { candidates }) }])
    const e = await rejection<unknown>(astro.objects.get('tau CMa'))
    expect(e).toBeInstanceOf(ArcosmosError)
    const err = e as ArcosmosError
    expect([err.status, err.code, err.message]).toEqual([300, 'ambiguous_identifier', 'Ambiguous'])
    expect(err.is('ambiguous_identifier') && err.details.candidates.map((c) => c.id)).toEqual(['a', 'b'])
    expect(err.is('not_found')).toBe(false)
  })

  it('keeps a not-found answer\'s suggestions', async () => {
    const suggestions = [{ id: 'x', canonical_name: 'Betelgeuse', name: 'Betelgeuse', similarity: 0.6 }]
    const { astro } = fakeClient([{ status: 404, json: error('not_found', 'No object', { suggestions }) }])
    const e = await rejection(astro.objects.get('Betelguese'))
    expect(e.is('not_found') && e.details?.suggestions[0]!.canonical_name).toBe('Betelgeuse')
  })

  it('names an answer that is not the API\'s by its status', async () => {
    const { astro } = fakeClient([{ status: 500, text: 'upstream connect error' }])
    const e = await rejection(astro.types.list())
    expect([e.status, e.code, e.message, e.details]).toEqual([500, 'http_500', 'upstream connect error', undefined])
  })

  it('does not retry a quota that is spent', async () => {
    const details = { plan: 'free', limit: 10000, used: 10000, resets_at: '2027-01-01T00:00:00.000Z' }
    const { astro, sent } = fakeClient([
      { status: 429, json: error('quota_exceeded', 'Quota', details), headers: { 'retry-after': '2000000' } },
    ])
    const e = await rejection(astro.types.list())
    expect(e.is('quota_exceeded') && e.details.used).toBe(10000)
    expect(e.retryAfter).toBe(2000000)
    expect(sent).toHaveLength(1)
  })

  it('does not retry a server error', async () => {
    const { astro, sent } = fakeClient([{ status: 500, json: error('internal_error', 'Oops') }])
    await expect(astro.types.list()).rejects.toMatchObject({ code: 'internal_error' })
    expect(sent).toHaveLength(1)
  })
})

describe('retries', () => {
  it('waits out a rate limit, then tries again', async () => {
    const { astro, sent } = fakeClient([
      { status: 429, json: error('rate_limited', 'Slow down'), headers: { 'retry-after': '0' } },
      { json: { data: [] } },
    ])
    expect(await astro.types.list()).toEqual({ data: [] })
    expect(sent).toHaveLength(2)
  })

  it('retries an unavailable API, up to maxRetries', async () => {
    const unavailable = { status: 503, json: error('unavailable', 'Try later'), headers: { 'retry-after': '0' } }
    const { astro, sent } = fakeClient([unavailable, unavailable, unavailable, unavailable], { maxRetries: 2 })
    await expect(astro.types.list()).rejects.toMatchObject({ status: 503, code: 'unavailable' })
    expect(sent).toHaveLength(3)
  })

  it('retries a failed connection, then gives up with a ConnectionError', async () => {
    const fail = () => Promise.reject(new TypeError('fetch failed'))
    const { astro, sent } = fakeClient([fail, fail], { maxRetries: 1 })
    const e = await rejection<unknown>(astro.types.list())
    expect(e).toBeInstanceOf(ConnectionError)
    expect((e as ConnectionError).timedOut).toBe(false)
    expect(sent).toHaveLength(2)
  })

  it('gives up at the timeout', async () => {
    const hang = (_: unknown, signal: AbortSignal | undefined) =>
      new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))
    const { astro } = fakeClient([hang], { maxRetries: 0, timeout: 20 })
    const e = await rejection<ConnectionError>(astro.types.list())
    expect(e).toBeInstanceOf(ConnectionError)
    expect(e.timedOut).toBe(true)
  })

  it('stops when the caller aborts, without retrying', async () => {
    const hang = (_: unknown, signal: AbortSignal | undefined) =>
      new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))
    const { astro, sent } = fakeClient([hang, hang])
    const controller = new AbortController()
    const request = astro.types.list({ signal: controller.signal })
    controller.abort(new Error('changed my mind'))
    await expect(request).rejects.toThrow('changed my mind')
    expect(sent).toHaveLength(1)
  })
})

describe('quota', () => {
  it('is what the last counted response said', async () => {
    const headers = { 'x-quota-limit': '10000', 'x-quota-remaining': '9876', 'x-quota-reset': '2027-01-01T00:00:00.000Z' }
    const { astro } = fakeClient([{ json: {}, headers }, { json: {} }])
    expect(astro.quota).toBeNull()
    await astro.types.list()
    await astro.account.get()
    expect(astro.quota).toEqual({ limit: 10000, remaining: 9876, resetsAt: new Date('2027-01-01T00:00:00.000Z') })
  })
})

describe('pages', () => {
  it('is the first page when awaited, asked for once', async () => {
    const { astro, sent } = fakeClient([{ json: page([1, 2], 'c2') }])
    const stars = astro.stars.search({ distance_max: '5 pc' })
    expect(stars).toBeInstanceOf(Paged)
    expect(sent).toHaveLength(0)
    expect((await stars).data).toEqual([1, 2])
    expect((await stars).data).toEqual([1, 2])
    expect(sent).toHaveLength(1)
  })

  it('follows the cursor with the same query when iterated', async () => {
    const { astro, sent } = fakeClient([{ json: page([1, 2], 'c2') }, { json: page([3], 'c3') }, { json: page([], null) }])
    const all: unknown[] = []
    for await (const star of astro.stars.search({ distance_max: '5 pc', limit: 2 })) all.push(star)
    expect(all).toEqual([1, 2, 3])
    expect(sent.map((s) => s.url)).toEqual([
      `${BASE}/stars?distance_max=5%20pc&limit=2`,
      `${BASE}/stars?distance_max=5%20pc&limit=2&cursor=c2`,
      `${BASE}/stars?distance_max=5%20pc&limit=2&cursor=c3`,
    ])
  })

  it('gives the pages themselves', async () => {
    const { astro } = fakeClient([{ json: page(['a'], 'n') }, { json: page(['b'], null) }])
    const pages = []
    for await (const p of astro.objects.members('M 45').pages()) pages.push(p.data)
    expect(pages).toEqual([['a'], ['b']])
  })

  it('reuses the first page it already has', async () => {
    const { astro, sent } = fakeClient([{ json: page([1], 'n') }, { json: page([2], null) }])
    const stars = astro.stars.bright()
    await stars
    const all = []
    for await (const s of stars) all.push(s)
    expect(all).toEqual([1, 2])
    expect(sent).toHaveLength(2)
  })
})
