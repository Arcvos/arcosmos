// The Solar System compilation's planets (ingest/curated/solar_system.toml): objects of
// their own, each with the radii the file copies from the IAU's report, orbiting the Sun.
import { afterAll, expect, it } from 'vitest'
import { ObjectResponseSchema, PlanetsResponseSchema } from '../../src/v1/schemas.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema } from '../helpers.ts'

const enc = encodeURIComponent

interface Entry {
  body: string
  quantity: string
  value: number
  error: number | null
  unit: string
  bibcode: string
}

describeWithDatabase('the Solar System compilation', () => {
  afterAll(closeDatabase)

  async function entries() {
    return database()<Entry[]>`
      select body, quantity, value, error, unit, bibcode from solar_system.entries
      order by source_row`
  }

  it('gives each planet an object, named and typed as the file says, with its radii as published', async () => {
    const rows = await entries()
    if (rows.length === 0) return // the compilation isn't loaded
    const bodies = [...new Set(rows.map((r) => r.body))]
    for (const name of bodies) {
      const { status, body } = await api(`/api/v1/objects/${enc(name)}`)
      expect(status, name).toBe(200)
      expectSchema(ObjectResponseSchema, body)
      expect(body.data).toMatchObject({ canonical_name: name, object_type: 'planet' })
      const own = body.data.measurements.filter((m: any) => m.source.catalog === 'solar-system')
      expect(own.map((m: any) => ({
        quantity: m.quantity, value: m.value, unit: m.unit, error: m.uncertainty?.value ?? null,
        bibcode: m.reference?.bibcode,
      })), name).toEqual(rows.filter((r) => r.body === name).map((r) => ({
        quantity: r.quantity, value: r.value, unit: r.unit, error: r.error, bibcode: r.bibcode,
      })))
      // It orbits the Sun, CNS5's object.
      expect(body.data.relations, name).toContainEqual(expect.objectContaining({
        relation: 'orbits',
        object: expect.objectContaining({ canonical_name: 'Sun' }),
        source: expect.objectContaining({ catalog: 'solar-system' }),
      }))
    }
  })

  it('lists the planets among the Sun\'s, while its planet count stays the archive\'s', async () => {
    const rows = await entries()
    if (rows.length === 0) return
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
    if (rows.length === 0) return
    const { status, body } = await api(`/api/v1/objects/Jupiter/nearby?radius=${enc('5 ly')}`)
    expect(status).toBe(200)
    expect(body.metadata.center.via).toBe('host_star')
    expect(body.metadata.center.object.canonical_name).toBe('Sun')
  })
})
