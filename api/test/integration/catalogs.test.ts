// Provenance: every catalog record a measurement names can be looked up, in the release
// the measurement says it came from.
import { afterAll, expect, it } from 'vitest'
import { CatalogResponseSchema, CatalogRowResponseSchema, CatalogsResponseSchema } from '../../src/v1/catalogs-schemas.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema, missing } from '../helpers.ts'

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

  it('gives every JMDC measurement of a star, in its object and in its record\'s rows', async () => {
    const [star] = await database()<{ object_id: string; record_key: string; rows: number; values: number }[]>`
      select r.object_id, r.record_key, count(*)::int as rows,
             (count(d."LDdiam") + count(d."UDdiam"))::int as values
      from object_catalog_records r
      join jmdc.diameters d on d."ID1" = r.record_key
      where r.catalog_id = 'jmdc'
      group by 1, 2 having count(*) > 3
      order by r.record_key limit 1`
    if (!star) return missing('a JMDC star with more than three rows')

    const { body } = await api(`/api/v1/objects/${star.object_id}`)
    const diameters = body.data.measurements.filter((m: any) => m.source.catalog === 'jmdc')
    expect(diameters).toHaveLength(star.values)
    expect(diameters.every((m: any) => m.unit === 'mas' && m.source.record === star.record_key)).toBe(true)
    expect(body.metadata.catalogs.map((c: any) => c.id)).toContain('jmdc')

    const record = await api(`/api/v1/catalogs/jmdc/records/${enc(star.record_key)}`)
    expect(record.status).toBe(200)
    expectSchema(CatalogRowResponseSchema, record.body)
    expect(record.body.data.rows).toHaveLength(star.rows)
    expect(record.body.data.columns).toEqual(record.body.data.rows[0])
  })

  it('answers 404 for the derived nearby-stars catalog, which has no records of its own', async () => {
    const { status } = await api('/api/v1/catalogs/nearby-stars/records/1')
    expect(status).toBe(404)
  })
})
