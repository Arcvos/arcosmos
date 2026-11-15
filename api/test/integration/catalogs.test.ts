// Provenance: every catalog record a measurement names can be looked up, in the release
// the measurement says it came from.
import { afterAll, expect, it } from 'vitest'
import { CatalogResponseSchema, CatalogRowResponseSchema, CatalogsResponseSchema } from '../../src/v1/catalogs-schemas.ts'
import { api, closeDatabase, describeWithDatabase, expectSchema } from '../helpers.ts'

const enc = encodeURIComponent

afterAll(closeDatabase)

describeWithDatabase('catalogs', () => {
  it('lists the hosted catalogs with SIMBAD\'s license', async () => {
    const { body } = await api('/api/v1/catalogs')
    expectSchema(CatalogsResponseSchema, body)
    const ids = body.data.map((c: any) => c.id)
    expect(ids).toEqual(expect.arrayContaining(['simbad', 'nasa-exoplanet-archive', 'cns5', 'gcns', 'nearby-stars']))
    expect(body.data.find((c: any) => c.id === 'simbad').license).toMatch(/ODbL/)
  })

  it('describes a catalog with its releases and columns', async () => {
    const { body } = await api('/api/v1/catalogs/gcns')
    expectSchema(CatalogResponseSchema, body)
    expect(body.data.releases.some((r: any) => r.status === 'active')).toBe(true)
  })

  it.each(['Proxima Centauri', 'TRAPPIST-1 e', 'Vega'])(
    'resolves every record %s\'s measurements cite, in the cited release', async (name) => {
      const { body } = await api(`/api/v1/objects/${enc(name)}`)
      const sources = new Map<string, any>()
      for (const m of body.data.measurements) {
        if (m.source.record !== undefined) sources.set(`${m.source.catalog}/${m.source.record}`, m.source)
      }
      expect(sources.size).toBeGreaterThan(0)
      for (const source of sources.values()) {
        const row = await api(`/api/v1/catalogs/${enc(source.catalog)}/records/${enc(source.record)}`)
        expect(row.status, `${source.catalog}/${source.record}`).toBe(200)
        expectSchema(CatalogRowResponseSchema, row.body)
        expect(row.body.data.source.release).toBe(source.release)
      }
    })

  it('answers 404 for the derived nearby-stars catalog, which has no records of its own', async () => {
    const { status } = await api('/api/v1/catalogs/nearby-stars/records/1')
    expect(status).toBe(404)
  })
})
