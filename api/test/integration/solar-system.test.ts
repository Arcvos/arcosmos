// The Solar System compilation (ingest/curated/solar_system.toml): the planets, objects of
// their own, each with the radii the file copies from the IAU's report and its orbit from
// JPL's pages, orbiting the Sun; and the Sun's nominal values, on CNS5's Sun.
import { afterAll, expect, it } from 'vitest'
import { ObjectResponseSchema, PlanetsResponseSchema } from '../../src/v1/schemas.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema, missing } from '../helpers.ts'

const enc = encodeURIComponent

interface Entry {
  body: string
  orbits: string | null
  quantity: string
  value: number
  error: number | null
  unit: string | null
  bibcode: string | null
  reference: string | null
  url: string | null
}

describeWithDatabase('the Solar System compilation', () => {
  afterAll(closeDatabase)

  async function entries() {
    return database()<Entry[]>`
      select e.body, b.orbits, e.quantity, e.value, e.error, e.unit, e.bibcode, e.reference, e.url
      from solar_system.entries e join solar_system.bodies b on b.name = e.body
      order by e.source_row`
  }

  /** A measurement as the test compares it, and the file's row in the same shape. */
  const asPublished = (m: any) => ({
    quantity: m.quantity, value: m.value, unit: m.unit, error: m.uncertainty?.value ?? null,
    reference: m.reference ?? null,
  })
  const asListed = (r: Entry) => ({
    quantity: r.quantity, value: r.value, unit: r.unit, error: r.error,
    reference: r.bibcode
      ? { bibcode: r.bibcode, url: `https://ui.adsabs.harvard.edu/abs/${enc(r.bibcode)}` }
      : { label: r.reference, url: r.url },
  })

  it('gives each planet an object, named and typed as the file says, with its values as published', async () => {
    const rows = (await entries()).filter((r) => r.orbits !== null)
    if (rows.length === 0) return missing('the Solar System compilation')
    const bodies = [...new Set(rows.map((r) => r.body))]
    for (const name of bodies) {
      const { status, body } = await api(`/api/v1/objects/${enc(name)}`)
      expect(status, name).toBe(200)
      expectSchema(ObjectResponseSchema, body)
      expect(body.data).toMatchObject({ canonical_name: name, object_type: 'planet' })
      const own = body.data.measurements.filter((m: any) => m.source.catalog === 'solar-system')
      expect(own.map(asPublished), name).toEqual(rows.filter((r) => r.body === name).map(asListed))
      // It orbits the Sun, CNS5's object.
      expect(body.data.relations, name).toContainEqual(expect.objectContaining({
        relation: 'orbits',
        object: expect.objectContaining({ canonical_name: 'Sun' }),
        source: expect.objectContaining({ catalog: 'solar-system' }),
      }))
    }
  })

  it("gives the Sun's own values to CNS5's Sun, which keeps its name and type", async () => {
    const rows = (await entries()).filter((r) => r.orbits === null)
    if (rows.length === 0) return missing('the Solar System compilation')
    expect([...new Set(rows.map((r) => r.body))]).toEqual(['Sun'])
    const { status, body } = await api('/api/v1/objects/Sun')
    expect(status).toBe(200)
    expectSchema(ObjectResponseSchema, body)
    expect(body.data).toMatchObject({ canonical_name: 'Sun', object_type: 'star' })
    expect(body.data.sources).toContainEqual(expect.objectContaining({ catalog: 'cns5' }))
    expect(body.data.sources).toContainEqual(expect.objectContaining({
      catalog: 'solar-system', record: 'Sun', match: expect.objectContaining({ method: 'catalog_name' }),
    }))
    const own = body.data.measurements.filter((m: any) => m.source.catalog === 'solar-system')
    expect(own.map(asPublished)).toEqual(rows.map(asListed))
    expect(own.map((m: any) => [m.quantity, m.value, m.unit])).toEqual([
      ['luminosity', 3.828e26, 'W'], ['effective_temperature', 5772, 'K'],
    ])
  })

  it('lists the planets among the Sun\'s, while its planet count stays the archive\'s', async () => {
    const rows = (await entries()).filter((r) => r.orbits !== null)
    if (rows.length === 0) return missing('the Solar System compilation')
    const bodies = new Set(rows.map((r) => r.body))
    const { body } = await api('/api/v1/objects/Sun/planets')
    expectSchema(PlanetsResponseSchema, body)
    const ours = body.data.filter((p: any) => p.relation.source.catalog === 'solar-system')
    expect(new Set(ours.map((p: any) => p.canonical_name))).toEqual(bodies)

    // planet_count is documented as the NASA Exoplanet Archive's, so 0 for the Sun.
    const near = (await api(`/api/v1/objects/Sun/nearby?radius=${enc('20 ly')}&has_planets=true&limit=1000`)).body
    expect(near.data.some((s: any) => s.source.catalog === 'cns5' && s.source.record === '0')).toBe(false)
  })

  it('stands a planet for the Sun in nearby search, as any planet stands for its star', async () => {
    const rows = await entries()
    if (rows.length === 0) return missing('the Solar System compilation')
    const { status, body } = await api(`/api/v1/objects/Jupiter/nearby?radius=${enc('5 ly')}`)
    expect(status).toBe(200)
    expect(body.metadata.center.via).toBe('host_star')
    expect(body.metadata.center.object.canonical_name).toBe('Sun')
  })
})
