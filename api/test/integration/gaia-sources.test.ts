// Gaia DR3 sources that no stored object stands for: read from the Gaia tiles and answered
// as objects with computed ids (gaia-objects.ts). The Worker's bucket is a fixture build of
// real rows (gaia-fixture.ts); everything else is the loaded database.
import { afterAll, expect, it } from 'vitest'
import { CatalogRowResponseSchema } from '../../src/v1/catalogs-schemas.ts'
import { gaiaObjectId } from '../../src/v1/gaia-objects.ts'
import { ResolveResponseSchema } from '../../src/v1/resolve.ts'
import { NearbyResponseSchema, ObjectResponseSchema, RateLimitedSchema } from '../../src/v1/schemas.ts'
import { CLIENT_KEY, TEST_KEY } from '../fixture-keys.ts'
import { PROXIMA_SOURCE, UNNAMED_SOURCE, fixtureBucket } from '../gaia-fixture.ts'
import {
  api, apiWithBindings, closeDatabase, database, describeWithDatabase, expectSchema, fakeLimiter, withKey,
} from '../helpers.ts'

const enc = encodeURIComponent
const CATALOGS = fixtureBucket()
const UNNAMED = `Gaia DR3 ${UNNAMED_SOURCE}`
const UNNAMED_ID = gaiaObjectId(UNNAMED_SOURCE)

/** A call to the Worker with the fixture build as its bucket. */
async function withTiles(path: string, init: RequestInit = {}) {
  const { response, body } = await apiWithBindings(path, withKey(TEST_KEY, init), { CATALOGS })
  return { status: response.status, body }
}

afterAll(closeDatabase)

describeWithDatabase('a Gaia source with no stored object', () => {
  it('has no stored object, or this suite tests nothing', async () => {
    const rows = await database()`select * from resolve_identifier(${UNNAMED})`
    expect(rows).toHaveLength(0)
  })

  it('is an object, built from its row of the tiles', async () => {
    const { status, body } = await withTiles(`/api/v1/objects/${enc(UNNAMED)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(ObjectResponseSchema, body)
    const [{ release }] = await database()<{ release: string }[]>`
      select release_identifier as release from catalog_releases where catalog_id = 'gaia-dr3' and status = 'active'`
    const source = { catalog: 'gaia-dr3', release, record: String(UNNAMED_SOURCE) }
    expect(body.data).toMatchObject({
      id: UNNAMED_ID, canonical_name: UNNAMED, object_type: null, relations: [],
      position: { ra: 150.0032320977235, dec: -61.413295722948135, frame: 'ICRS', epoch: 2016 },
      identifiers: [{ identifier: UNNAMED, namespace: 'gaia_dr3' }],
      sources: [source],
    })
    const parallax = body.data.measurements.find((m: any) => m.quantity === 'parallax')
    expect(parallax).toMatchObject({ value: 29.891442544151666, unit: 'mas', source })
    expect(parallax.uncertainty.value).toBe(0.012024278)
    // Its distance from the Sun, from Gaia's parallax.
    expect(body.data.derived).toEqual([expect.objectContaining({
      quantity: 'distance', value: 1000 / parallax.value, unit: 'pc', method: 'parallax', inputs: [parallax],
    })])
    expect(body.metadata.resolution).toMatchObject({ method: 'identifier', namespace: 'gaia_dr3', source_catalog: 'gaia-dr3' })
    expect(body.metadata.catalogs.map((c: any) => c.id)).toEqual(['gaia-dr3'])
    expect(body.metadata.catalogs[0].citation).toMatch(/Gaia Collaboration/)
  })

  it('is the same object by its computed id, in any route', async () => {
    const byId = await withTiles(`/api/v1/objects/${UNNAMED_ID}`)
    expect(byId.status).toBe(200)
    expect(byId.body.data.canonical_name).toBe(UNNAMED)
    expect(byId.body.metadata.resolution).toEqual({ query: UNNAMED_ID, method: 'object_id' })

    for (const route of ['planets', 'members', 'parents', 'solutions', 'classifications']) {
      const { status, body } = await withTiles(`/api/v1/objects/${UNNAMED_ID}/${route}`)
      expect(status, route).toBe(200)
      expect(body.data, route).toEqual([])
      expect(body.metadata.target, route).toEqual({ id: UNNAMED_ID, canonical_name: UNNAMED, object_type: null })
    }
  })

  it('is a center for a search of the nearby stars and of the sky', async () => {
    // It is a GCNS row, about 33 pc away, though nothing links an object to it.
    const nearby = await withTiles(`/api/v1/objects/${enc(UNNAMED)}/nearby?radius=${enc('10 ly')}&limit=5`)
    expect(nearby.status, JSON.stringify(nearby.body?.error)).toBe(200)
    expectSchema(NearbyResponseSchema, nearby.body)
    expect(nearby.body.metadata.center).toMatchObject({
      object: { id: UNNAMED_ID }, source: { catalog: 'gcns', record: String(UNNAMED_SOURCE) },
    })
    const cone = await withTiles(`/api/v1/objects/${enc(UNNAMED)}/cone?radius=${enc('30 arcsec')}`)
    expect(cone.status, JSON.stringify(cone.body?.error)).toBe(200)
    expect(cone.body.metadata.center).toMatchObject({
      ra: 150.0032320977235, epoch: 2016, source: { catalog: 'gaia-dr3', record: String(UNNAMED_SOURCE) },
    })
  })

  it('resolves in a batch, beside stored objects and unknown names', async () => {
    const identifiers = [UNNAMED, 'Sirius', `Gaia DR3 ${UNNAMED_SOURCE + 1n}`, 'no such object']
    const { status, body } = await withTiles('/api/v1/objects/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifiers }),
    })
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(ResolveResponseSchema, body)
    expect(body.data.map((r: any) => r.status)).toEqual(['resolved', 'resolved', 'not_found', 'not_found'])
    expect(body.data[0].object.id).toBe(UNNAMED_ID)
    expect(body.data[0].position.ra).toBe(150.0032320977235)
  })

  it('is a record of the catalog, every column as published', async () => {
    const { status, body } = await withTiles(`/api/v1/catalogs/gaia-dr3/records/${UNNAMED_SOURCE}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(CatalogRowResponseSchema, body)
    const value = (name: string) => body.data.columns.find((c: any) => c.name === name)
    expect(value('source_id').value).toBe(String(UNNAMED_SOURCE))
    expect(value('phot_g_mean_mag')).toMatchObject({ value: 13.373746, unit: 'mag' })
    expect(value('parallax_error').value).toBe(0.012024278)
    // Our sort key isn't Gaia's column.
    expect(value('_healpix_29')).toBeUndefined()
    expect(body.data.columns).toHaveLength(32)
  })
})

describeWithDatabase('a Gaia source a stored object stands for', () => {
  it('is that object, by designation and by the id computed for its source', async () => {
    const stored = await withTiles(`/api/v1/objects/${enc(`Gaia DR3 ${PROXIMA_SOURCE}`)}`)
    expect(stored.body.data.canonical_name).toBe('Proxima Centauri')
    // An id computed before the source was matched leads to the object, as a merged id does.
    const computed = gaiaObjectId(PROXIMA_SOURCE)
    const { status, body } = await withTiles(`/api/v1/objects/${computed}`)
    expect(status).toBe(200)
    expect(body.data.id).toBe(stored.body.data.id)
    expect(body.metadata.resolution).toEqual({ query: computed, method: 'object_id', merged_from: computed })
  })
})

// The response cache is shared by every test file, and would answer a URL asked for before
// without reading the tiles, so these ask for spellings of their own.
describeWithDatabase('the site\'s visitors reading the tiles (RL_GAIA)', () => {
  const visitor = { 'x-arcosmos-visitor': '203.0.113.9' }
  const asVisitor = () => withKey(CLIENT_KEY, { headers: visitor })

  it('are counted once per request that reads, by client and address', async () => {
    const limiter = fakeLimiter(true)
    const CATALOGS = fixtureBucket()  // its own, so the isolate has kept nothing of it
    const read = await apiWithBindings(`/api/v1/objects/${enc(`gaia dr3 ${UNNAMED_SOURCE}`)}`, asVisitor(), { CATALOGS, RL_GAIA: limiter })
    expect(read.response.status, JSON.stringify(read.body?.error)).toBe(200)
    expect(limiter.keys).toEqual([`${CLIENT_KEY.id}:203.0.113.9`])

    // The isolate kept where the source is, so this reads nothing and counts nothing.
    const again = fakeLimiter(false)
    const parents = await apiWithBindings(`/api/v1/objects/${UNNAMED_ID}/parents?limit=7`, asVisitor(), { CATALOGS, RL_GAIA: again })
    expect(parents.response.status).toBe(200)
    expect(again.keys).toEqual([])
  })

  it('are refused with 429 once over the limit, and a minute\'s Retry-After', async () => {
    const limiter = fakeLimiter(false)
    const { response, body } = await apiWithBindings(`/api/v1/objects/${enc(`GAIA DR3 ${UNNAMED_SOURCE}`)}`, asVisitor(), { CATALOGS: fixtureBucket(), RL_GAIA: limiter })
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('60')
    expectSchema(RateLimitedSchema, body)
  })

  it('aren\'t what a stored object costs, nor a customer\'s requests', async () => {
    const refusing = fakeLimiter(false)
    const stored = await apiWithBindings(`/api/v1/objects/${enc('proxima  centauri')}`, asVisitor(), { CATALOGS: fixtureBucket(), RL_GAIA: refusing })
    expect(stored.response.status).toBe(200)

    const customer = await apiWithBindings(`/api/v1/objects/${enc(`Gaia dr3 ${UNNAMED_SOURCE}`)}`, withKey(TEST_KEY), { CATALOGS: fixtureBucket(), RL_GAIA: refusing })
    expect(customer.response.status).toBe(200)
    expect(refusing.keys).toEqual([])
  })
})

describeWithDatabase('what the tiles don\'t hold', () => {
  it('is not found: a source id Gaia DR3 doesn\'t have, and an id computed for one', async () => {
    const missing = UNNAMED_SOURCE + 1n
    for (const identifier of [`Gaia DR3 ${missing}`, gaiaObjectId(missing)]) {
      const { status, body } = await withTiles(`/api/v1/objects/${enc(identifier)}`)
      expect(status, identifier).toBe(404)
      expect(body.error.code).toBe('not_found')
    }
    expect((await withTiles(`/api/v1/catalogs/gaia-dr3/records/${missing}`)).status).toBe(404)
    expect((await withTiles('/api/v1/catalogs/gaia-dr3/records/not-a-number')).status).toBe(404)
  })

  it('is not found either where no build can be read, rather than an error', async () => {
    // The suite's own bucket is empty.
    const record = await api(`/api/v1/catalogs/gaia-dr3/records/${PROXIMA_SOURCE}`)
    expect(record.status).toBe(404)
    const object = await api(`/api/v1/objects/${gaiaObjectId(UNNAMED_SOURCE + 2n)}`)
    expect(object.status).toBe(404)
  })
})
