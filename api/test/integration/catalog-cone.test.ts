// GET /catalogs/{id}/cone over Gaia DR3: the fixture build of real rows as the Worker's
// bucket (gaia-fixture.ts), and the loaded database for the objects the rows link to.
// The response cache is shared by every test file, so each request here asks for a cone
// no other test does.
import { afterAll, expect, it } from 'vitest'
import { CatalogConeResponseSchema } from '../../src/v1/catalog-cone.ts'
import { gaiaObjectId } from '../../src/v1/gaia-objects.ts'
import { NotFoundSchema, InvalidRequestSchema } from '../../src/v1/schemas.ts'
import { TEST_KEY } from '../fixture-keys.ts'
import { PROXIMA_SOURCE, UNNAMED_SOURCE, fixtureBucket } from '../gaia-fixture.ts'
import { apiWithBindings, closeDatabase, describeWithDatabase, expectSchema, withKey } from '../helpers.ts'

const CATALOGS = fixtureBucket()
const enc = encodeURIComponent

afterAll(closeDatabase)

async function cone(query: string, catalog = 'gaia-dr3') {
  const { response, body } = await apiWithBindings(`/api/v1/catalogs/${catalog}/cone?${query}`, withKey(TEST_KEY), { CATALOGS })
  return { status: response.status, body }
}

async function page(query: string) {
  const { status, body } = await cone(query)
  expect(status, JSON.stringify(body?.error)).toBe(200)
  expectSchema(CatalogConeResponseSchema, body)
  return body
}

/** A source's own row, as the records route gives it. */
async function record(sourceId: bigint) {
  const { response, body } = await apiWithBindings(`/api/v1/catalogs/gaia-dr3/records/${sourceId}`, withKey(TEST_KEY), { CATALOGS })
  expect(response.status).toBe(200)
  return Object.fromEntries(body.data.columns.map((c: { name: string; value: unknown }) => [c.name, c.value]))
}

function haversineArcsec(ra1: number, dec1: number, ra2: number, dec2: number) {
  const r = Math.PI / 180
  const h = Math.sin(((dec2 - dec1) * r) / 2) ** 2 + Math.cos(dec1 * r) * Math.cos(dec2 * r) * Math.sin(((ra2 - ra1) * r) / 2) ** 2
  return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / r * 3600
}

describeWithDatabase('GET /catalogs/gaia-dr3/cone', () => {
  it('gives each row as published, its separation, and the object it links to', async () => {
    const proxima = await record(PROXIMA_SOURCE)
    const body = await page(`ra=${proxima.ra}&dec=${proxima.dec}&radius=${enc('40 arcmin')}&limit=1000`)
    expect(body.metadata.page.next_cursor).toBeNull()
    expect(body.data.length).toBeGreaterThan(3)

    // Every column the catalog documents, in its order, as the records route gives it.
    const names = body.metadata.columns.map((c: { name: string }) => c.name)
    expect(names).toEqual(Object.keys(proxima))
    const row = body.data.find((r: any) => r.source.record === String(PROXIMA_SOURCE))
    expect(row.values).toEqual(proxima)
    expect(row.separation.value).toBeLessThan(1e-6)
    expect(row.source).toMatchObject({ catalog: 'gaia-dr3', record: String(PROXIMA_SOURCE) })

    // Proxima's source links to the stored object that resolving its designation gives.
    const { response, body: resolved } = await apiWithBindings(
      `/api/v1/objects/${enc(`Gaia DR3 ${PROXIMA_SOURCE}`)}`, withKey(TEST_KEY), { CATALOGS })
    expect(response.status).toBe(200)
    expect(row.object.id).toBe(resolved.data.id)
    expect(body.metadata.catalogs.map((c: { id: string }) => c.id)).toContain('gaia-dr3')

    for (const r of body.data) {
      expect(r.separation.value).toBeCloseTo(haversineArcsec(proxima.ra, proxima.dec, r.values.ra, r.values.dec), 6)
      expect(r.separation.value).toBeLessThanOrEqual(40 * 60)
    }
  })

  it('makes a source no stored object stands for an object of its own', async () => {
    const unnamed = await record(UNNAMED_SOURCE)
    const body = await page(`ra=${unnamed.ra}&dec=${unnamed.dec}&radius=${enc('0.5 arcsec')}`)
    expect(body.data).toHaveLength(1)
    expect(body.data[0].object).toEqual({
      id: gaiaObjectId(UNNAMED_SOURCE), canonical_name: `Gaia DR3 ${UNNAMED_SOURCE}`, object_type: null,
    })
  })

  it('pages through the cone in a fixed order, every row once', async () => {
    const proxima = await record(PROXIMA_SOURCE)
    const center = `ra=${proxima.ra}&dec=${proxima.dec}&radius=${enc('41 arcmin')}`
    const whole = await page(`${center}&limit=1000`)
    const ids: string[] = []
    let cursor: string | null = null
    let pages = 0
    do {
      const body = await page(`${center}&limit=2${cursor ? `&cursor=${cursor}` : ''}`)
      expect(body.data.length).toBeLessThanOrEqual(2)
      ids.push(...body.data.map((r: any) => r.source.record))
      cursor = body.metadata.page.next_cursor
      pages++
    } while (cursor && pages < 100)
    expect(cursor).toBeNull()
    expect(ids).toEqual(whole.data.map((r: any) => r.source.record))
  })

  it('keeps only the rows within every bound given', async () => {
    const proxima = await record(PROXIMA_SOURCE)
    const center = `ra=${proxima.ra}&dec=${proxima.dec}&radius=${enc('42 arcmin')}&limit=1000`
    const all = (await page(center)).data
    const bright = await page(`${center}&g_mag_max=${enc('15 mag')}&parallax_min=${enc('1 mas')}&parallax_over_error_min=5`)
    const expected = all.filter((r: any) => typeof r.values.phot_g_mean_mag === 'number' && r.values.phot_g_mean_mag <= 15
      && typeof r.values.parallax === 'number' && r.values.parallax >= 1
      && r.values.parallax / r.values.parallax_error >= 5)
    expect(bright.data.map((r: any) => r.source.record)).toEqual(expected.map((r: any) => r.source.record))
    expect(bright.metadata.query).toMatchObject({
      g_mag_max: { value: 15, unit: 'mag', mag: 15 }, parallax_min: { value: 1, unit: 'mas', mas: 1 },
      parallax_over_error_min: 5, g_mag_min: null,
    })
  })

  it('is a 404 for a catalog with no cone search, or none at all', async () => {
    for (const catalog of ['simbad', 'no-such-catalog']) {
      const { status, body } = await cone(`ra=10&dec=10&radius=${enc('1 arcsec')}`, catalog)
      expect(status).toBe(404)
      expectSchema(NotFoundSchema, body)
    }
  })

  it('is a 400 for bounds the wrong way round, and for a cursor from another cone', async () => {
    const reversed = await cone(`ra=10&dec=10&radius=${enc('1 arcsec')}&g_mag_min=${enc('15 mag')}&g_mag_max=${enc('10 mag')}`)
    expect(reversed.status).toBe(400)
    expectSchema(InvalidRequestSchema, reversed.body)

    const proxima = await record(PROXIMA_SOURCE)
    const first = await page(`ra=${proxima.ra}&dec=${proxima.dec}&radius=${enc('43 arcmin')}&limit=1`)
    const cursor = first.metadata.page.next_cursor
    expect(cursor).not.toBeNull()
    const other = await cone(`ra=${proxima.ra}&dec=${proxima.dec}&radius=${enc('44 arcmin')}&cursor=${cursor}`)
    expect(other.status).toBe(400)
    expect(other.body.error.details.issues[0].path).toBe('cursor')
  })
})
