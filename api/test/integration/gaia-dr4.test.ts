// Gaia DR4 in the API (GAIA_DR4.md): DR4 sources as objects, DR4 as the default for DR3
// sources no stored object stands for, and DR4's values on stored objects. The Worker's bucket
// is a fixture of real rows holding DR3 and DR4 (gaia-fixture.ts); everything else is the
// loaded database, with the gaia-dr4 catalog registered (`pnpm ingest gaia-release --release dr4`).
import { afterAll, expect, it } from 'vitest'
import { CatalogRowResponseSchema } from '../../src/v1/catalogs-schemas.ts'
import { gaiaDr4ObjectId, gaiaObjectId } from '../../src/v1/gaia-objects.ts'
import { ObjectResponseSchema } from '../../src/v1/schemas.ts'
import { TEST_KEY } from '../fixture-keys.ts'
import {
  DR4_ONLY, PROXIMA_DR4, PROXIMA_SOURCE, RENUMBERED_DR3, RENUMBERED_DR4, SAME_NUMBER, UNNAMED_DR4, UNNAMED_SOURCE,
  fixtureBucket,
} from '../gaia-fixture.ts'
import { apiWithBindings, closeDatabase, database, describeWithDatabase, expectSchema, withKey } from '../helpers.ts'

const enc = encodeURIComponent
const CATALOGS = fixtureBucket({ dr4: true })

async function withTiles(path: string) {
  const { response, body } = await apiWithBindings(path, withKey(TEST_KEY, {}), { CATALOGS })
  return { status: response.status, body }
}

const stored = async (designation: string) =>
  (await database()`select * from resolve_identifier(${designation})`).length > 0

afterAll(closeDatabase)

describeWithDatabase('a Gaia DR4 source with no stored object', () => {
  it('is an object of its own, with DR4\'s values and their warnings', async () => {
    const designation = `Gaia DR4 ${DR4_ONLY}`
    const { status, body } = await withTiles(`/api/v1/objects/${enc(designation)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(ObjectResponseSchema, body)
    expect(body.data).toMatchObject({
      id: gaiaDr4ObjectId(DR4_ONLY), canonical_name: designation, object_type: null,
      position: { frame: 'ICRS', epoch: 2017.5, source: { catalog: 'gaia-dr4' } },
      identifiers: [{ identifier: designation, namespace: 'gaia_dr4' }],
      sources: [{ catalog: 'gaia-dr4', record: String(DR4_ONLY) }],
    })
    const quantities = body.data.measurements.map((m: any) => m.quantity)
    expect(quantities).toContain('parallax')
    expect(quantities).toContain('parallax_zero_point')
    expect(quantities).not.toContain('radius')
    expect(quantities).not.toContain('effective_temperature')
    expect(body.metadata.resolution).toMatchObject({ namespace: 'gaia_dr4', matched_by: 'catalog_record', source_catalog: 'gaia-dr4' })
    const catalog = body.metadata.catalogs.find((c: any) => c.id === 'gaia-dr4')
    expect(catalog.license).toMatch(/CC BY-NC 3\.0 IGO/)
    expect(catalog.citation).toMatch(/Data Release 4/)
  })

  it('is the same object by its computed id, in the routes that take one', async () => {
    const id = gaiaDr4ObjectId(DR4_ONLY)
    const byId = await withTiles(`/api/v1/objects/${id}`)
    expect(byId.status).toBe(200)
    expect(byId.body.metadata.resolution).toEqual({ query: id, method: 'object_id' })
    for (const route of ['planets', 'members', 'parents', 'solutions', 'classifications']) {
      const { status, body } = await withTiles(`/api/v1/objects/${id}/${route}`)
      expect(status, `${route}: ${JSON.stringify(body?.error)}`).toBe(200)
      expect(body.data).toEqual([])
    }
    const cone = await withTiles(`/api/v1/objects/${id}/cone?radius=${enc('5 arcsec')}`)
    expect(cone.status, JSON.stringify(cone.body?.error)).toBe(200)
    expect(cone.body.metadata.center).toMatchObject({ epoch: 2017.5, source: { catalog: 'gaia-dr4' } })
  })

  it('is not found when DR4 has no such source', async () => {
    const { status } = await withTiles(`/api/v1/objects/${enc(`Gaia DR4 ${DR4_ONLY + 1n}`)}`)
    expect(status).toBe(404)
  })

  it('has every column of its record, the companion\'s after the core\'s', async () => {
    const { status, body } = await withTiles(`/api/v1/catalogs/gaia-dr4/records/${DR4_ONLY}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(CatalogRowResponseSchema, body)
    const names = body.data.columns.map((c: any) => c.name)
    expect(names.indexOf('teff_gspphot')).toBeGreaterThan(names.indexOf('ra'))
    expect(body.data.columns.find((c: any) => c.name === 'unreliable_astrometry').value).toBeTypeOf('boolean')
    expect(names).not.toContain('_healpix_29')
  })
})

describeWithDatabase('DR4 as the default for Gaia sources with no stored object', () => {
  it('has no stored objects for the fixture\'s unnamed sources, or this suite tests nothing', async () => {
    expect(await stored(`Gaia DR3 ${UNNAMED_SOURCE}`)).toBe(false)
    expect(await stored(`Gaia DR3 ${RENUMBERED_DR3}`)).toBe(false)
  })

  it('answers a DR3 designation with the DR4 source it probably is', async () => {
    const { status, body } = await withTiles(`/api/v1/objects/${enc(`gaia  dr3 ${UNNAMED_SOURCE}`)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expect(body.data.id).toBe(gaiaDr4ObjectId(UNNAMED_DR4))
    expect(body.metadata.resolution).toMatchObject({
      matched_identifier: `Gaia DR3 ${UNNAMED_SOURCE}`, namespace: 'gaia_dr3', matched_by: 'dr3_neighbourhood',
    })
    expect(body.data.identifiers.map((i: any) => i.identifier)).toEqual([`Gaia DR4 ${UNNAMED_DR4}`, `Gaia DR3 ${UNNAMED_SOURCE}`])
    expect(body.data.sources.map((s: any) => s.catalog)).toEqual(['gaia-dr4', 'gaia-dr3'])
    // GCNS keys the nearby-stars table by DR3 id, which the DR4 object reaches through its link.
    const nearby = await withTiles(`/api/v1/objects/${body.data.id}/nearby?radius=${enc('1 pc')}`)
    expect(nearby.status, JSON.stringify(nearby.body?.error)).toBe(200)
  })

  it('leads a DR3 computed id there too, as a merged id', async () => {
    const id = gaiaObjectId(UNNAMED_SOURCE).toUpperCase()
    const { status, body } = await withTiles(`/api/v1/objects/${id}`)
    expect(status).toBe(200)
    expect(body.data.id).toBe(gaiaDr4ObjectId(UNNAMED_DR4))
    expect(body.metadata.resolution).toEqual({ query: id, method: 'object_id', merged_from: id })
  })

  it('follows a renumbered source to its new number', async () => {
    const { status, body } = await withTiles(`/api/v1/objects/${enc(`Gaia DR3 ${RENUMBERED_DR3}`)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expect(body.data.id).toBe(gaiaDr4ObjectId(RENUMBERED_DR4))
    expect(body.data.canonical_name).toBe(`Gaia DR4 ${RENUMBERED_DR4}`)
  })

  it('is typed from DR4\'s classification, in every route that names it', async () => {
    // The fixture's unnamed star: DSC-Combmod gives it a star probability of 1.
    const id = gaiaDr4ObjectId(UNNAMED_DR4)
    const { status, body } = await withTiles(`/api/v1/objects/${enc(`Gaia DR4  ${UNNAMED_DR4}`)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expect(body.data).toMatchObject({ id, object_type: 'star', object_type_source: { catalog: 'gaia-dr4' } })
    // A route that reads only the class columns, not the row, agrees.
    const types = await withTiles(`/api/v1/objects/${id}/classifications`)
    expect(types.status, JSON.stringify(types.body?.error)).toBe(200)
    expect(types.body.data).toEqual([])
    expect(types.body.metadata.target).toMatchObject({ id, object_type: 'star' })
    expect(types.body.metadata.current_types.canonical).toMatchObject({ type: 'star', source: { catalog: 'gaia-dr4' } })
    expect(types.body.metadata.catalogs.map((c: any) => c.id)).toContain('gaia-dr4')
    // A source with no classification stays untyped.
    const untyped = await withTiles(`/api/v1/objects/${gaiaDr4ObjectId(DR4_ONLY)}/parents`)
    expect(untyped.body.metadata.target).toMatchObject({ object_type: null })
  })

  it('keeps DR3 objects where no DR4 build is published', async () => {
    const { response, body } = await apiWithBindings(`/api/v1/objects/${enc(`GAIA DR3 ${UNNAMED_SOURCE}`)}`,
      withKey(TEST_KEY, {}), { CATALOGS: fixtureBucket() })
    expect(response.status).toBe(200)
    expect(body.data.id).toBe(gaiaObjectId(UNNAMED_SOURCE))
  })
})

describeWithDatabase('a stored object with a Gaia DR4 counterpart', () => {
  it('is what its DR4 designation resolves to', async () => {
    expect(await stored(`Gaia DR3 ${PROXIMA_SOURCE}`)).toBe(true)
    const { status, body } = await withTiles(`/api/v1/objects/${enc(`Gaia DR4 ${PROXIMA_DR4}`)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expect(body.data.canonical_name).toBe('Proxima Centauri')
    expect(body.metadata.resolution).toMatchObject({ namespace: 'gaia_dr4', matched_by: 'dr3_neighbourhood' })
  })

  it('lists DR4\'s designation, record and measurements apart from DR3\'s', async () => {
    const { status, body } = await withTiles(`/api/v1/objects/${enc('proxima  CENTAURI')}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(ObjectResponseSchema, body)
    const dr4 = body.data.identifiers.find((i: any) => i.namespace === 'gaia_dr4')
    expect(dr4).toMatchObject({ identifier: `Gaia DR4 ${PROXIMA_DR4}` })
    expect(body.data.sources).toContainEqual(expect.objectContaining({
      catalog: 'gaia-dr4', record: String(PROXIMA_DR4), match: { method: 'dr3_neighbourhood', confidence: 1 },
    }))
    const fromDr4 = body.data.measurements.filter((m: any) => m.source.catalog === 'gaia-dr4')
    expect(fromDr4.map((m: any) => m.quantity)).toContain('parallax')
    expect(body.metadata.catalogs.map((c: any) => c.id)).toContain('gaia-dr4')
  })
})

describeWithDatabase('a stored object whose DR4 source ESA gives no DR3 counterpart', () => {
  // Stein 2051 B: DR4's source has an orbital solution and no dr3_source_id; the DR3 source of
  // the same number, which SIMBAD links to the star, lies on it once moved.
  it('is what its DR4 designation resolves to, by the number and the position', async () => {
    expect(await stored(`Gaia DR3 ${SAME_NUMBER}`)).toBe(true)
    const { status, body } = await withTiles(`/api/v1/objects/${enc(`gaia dr4 ${SAME_NUMBER}`)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expect(body.data.canonical_name).toBe('Stein 2051 B')
    expect(body.metadata.resolution).toMatchObject({ namespace: 'gaia_dr4', matched_by: 'same_source_id_and_position' })
    const byId = await withTiles(`/api/v1/objects/${gaiaDr4ObjectId(SAME_NUMBER)}`)
    expect(byId.status).toBe(200)
    expect(byId.body.data.id).toBe(body.data.id)
  })

  it('lists DR4\'s designation and record, naming how they were matched', async () => {
    const { status, body } = await withTiles(`/api/v1/objects/${enc('stein  2051 B')}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expect(body.data.identifiers).toContainEqual(expect.objectContaining({
      identifier: `Gaia DR4 ${SAME_NUMBER}`, namespace: 'gaia_dr4',
      sources: [expect.objectContaining({ catalog: 'gaia-dr4', method: 'same_source_id_and_position' })],
    }))
    expect(body.data.sources).toContainEqual(expect.objectContaining({
      catalog: 'gaia-dr4', record: String(SAME_NUMBER), match: { method: 'same_source_id_and_position', confidence: 1 },
    }))
  })
})
