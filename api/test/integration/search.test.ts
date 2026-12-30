// /exoplanets and /stars: filter totals against SQL, complete paging, derived values.
import { afterAll, expect, it } from 'vitest'
import { ExoplanetSearchResponseSchema } from '../../src/v1/exoplanets-schemas.ts'
import { PC_PER_LY } from '../../src/v1/quantities.ts'
import { StarSearchResponseSchema } from '../../src/v1/stars-schemas.ts'
import { allPages, api, closeDatabase, database, describeWithDatabase, expectSchema } from '../helpers.ts'

const enc = encodeURIComponent
const total = async (path: string): Promise<number> => {
  const { status, body } = await api(path)
  expect(status, JSON.stringify(body?.error)).toBe(200)
  return body.metadata.page.total
}

afterAll(closeDatabase)

describeWithDatabase('GET /exoplanets', () => {
  it('matches its schema', async () => {
    const { body } = await api(`/api/v1/exoplanets?distance_max=${enc('50 ly')}&limit=5`)
    expectSchema(ExoplanetSearchResponseSchema, body)
  })

  it('counts what SQL counts for distance and discovery-year filters', async () => {
    const db = database()
    const [{ near }] = await db<{ near: number }[]>`
      select count(*)::int as near from nea.pscomppars where sy_dist <= ${50 * PC_PER_LY}::float8`
    expect(await total(`/api/v1/exoplanets?distance_max=${enc('50 ly')}&limit=1`)).toBe(near)
    const [{ years }] = await db<{ years: number }[]>`
      select count(*)::int as years from nea.pscomppars where disc_year between 2020 and 2022`
    expect(await total('/api/v1/exoplanets?discovery_year_min=2020&discovery_year_max=2022&limit=1')).toBe(years)
  })

  it('pages through every planet once', async () => {
    const { items } = await allPages('/api/v1/exoplanets?sort=name&limit=500')
    const names = items.map((p: any) => p.name)
    const [{ n }] = await database()<{ n: number }[]>`select count(*)::int as n from nea.pscomppars`
    expect(names.length).toBe(n)
    expect(new Set(names).size).toBe(n)
  })

  // The tests' bucket holds no Gaia DR4 build unless one is bound, so here GET /objects reads no
  // DR4 parallax: a host placed by one is left to host-distances.test.ts.
  it("gives each host the distance its own page gives", async () => {
    const near = await api('/api/v1/exoplanets?sort=host_distance&limit=60')
    const far = await api('/api/v1/exoplanets?sort=host_distance&order=desc&limit=60')
    const planets = [...near.body.data, ...far.body.data]
    expectSchema(ExoplanetSearchResponseSchema, near.body)
    const hosts = new Map(planets.map((p: any) => [p.host.object.id, p]))
    expect(hosts.size).toBeGreaterThan(20)
    const all = [...hosts]
    for (let i = 0; i < all.length; i += 10) {
      await Promise.all(all.slice(i, i + 10).map(async ([id, planet]) => {
        const { status, body } = await api(`/api/v1/objects/${id}`)
        expect(status).toBe(200)
        const own = body.data.derived.find((d: any) => d.quantity === 'distance') ?? null
        if (planet.host_distance?.inputs[0].source.catalog === 'gaia-dr4') return
        expect(planet.host_distance, planet.name).toEqual(own)
      }))
    }
    const used = new Set(near.body.data.flatMap((p: any) => p.host_distance?.inputs.map((m: any) => m.source.catalog) ?? []))
    expect(near.body.metadata.catalogs.map((c: any) => c.id)).toEqual(expect.arrayContaining([...used]))
  })

  it("filters and pages by the host's distance, apart from the archive's", async () => {
    const { items } = await allPages('/api/v1/exoplanets?sort=host_distance&limit=500')
    const value = (p: any): number | null => p.host_distance?.value ?? null
    const known = items.filter((p: any) => value(p) !== null)
    // Nearest first, then the planets whose host has none, each planet once.
    expect(items.slice(known.length).every((p: any) => value(p) === null)).toBe(true)
    known.forEach((p: any, i: number) => { if (i > 0) expect(value(p)).toBeGreaterThanOrEqual(value(known[i - 1])!) })
    const [{ n }] = await database()<{ n: number }[]>`select count(*)::int as n from nea.pscomppars`
    expect(new Set(items.map((p: any) => p.name)).size).toBe(n)

    const within = known.filter((p: any) => value(p)! <= 10)
    const beyond = known.filter((p: any) => value(p)! >= 10)
    const { body } = await api(`/api/v1/exoplanets?host_distance_max=${enc('10 pc')}&sort=host_distance&limit=500`)
    expect(body.data.map((p: any) => p.name)).toEqual(within.slice(0, 500).map((p: any) => p.name))
    expect(body.metadata.page.total).toBe(within.length)
    expect(body.metadata.query.host_distance_max).toEqual({ value: 10, unit: 'pc', pc: 10 })
    expect(await total(`/api/v1/exoplanets?host_distance_min=${enc('10 pc')}&limit=1`)).toBe(beyond.length)
  })

  it('refuses a cursor from a search without the host distance bound', async () => {
    const first = await api('/api/v1/exoplanets?limit=1')
    const { status } = await api(`/api/v1/exoplanets?limit=1&host_distance_max=${enc('50 pc')}&cursor=${first.body.metadata.page.next_cursor}`)
    expect(status).toBe(400)
  })
})

describeWithDatabase('GET /stars', () => {
  it('matches its schema', async () => {
    const { body } = await api(`/api/v1/stars?distance_max=${enc('10 pc')}&limit=5`)
    expectSchema(StarSearchResponseSchema, body)
  })

  it('counts what SQL counts for distance, magnitude and planet filters', async () => {
    const db = database()
    const [{ near }] = await db<{ near: number }[]>`select count(*)::int as near from nearby.stars where distance_pc <= 10`
    expect(await total(`/api/v1/stars?distance_max=${enc('10 pc')}&limit=1`)).toBe(near)
    const [{ bright }] = await db<{ bright: number }[]>`select count(*)::int as bright from nearby.stars where g_mag <= 6`
    expect(await total(`/api/v1/stars?g_mag_max=${enc('6 mag')}&limit=1`)).toBe(bright)
    const [{ hosts }] = await db<{ hosts: number }[]>`
      select count(*)::int as hosts from (
        select distinct so.catalog_release_id, so.source_catalog_id, so.source_row
        from nearby.star_objects so
        join astronomical_objects m on m.id = so.object_id
        -- planet_count is the NASA Exoplanet Archive's: the Sun's planets don't count.
        join object_relations x on x.relation = 'orbits' and x.source_catalog_id = 'nasa-exoplanet-archive'
        join astronomical_objects h on h.id = x.related_object_id and coalesce(h.merged_into, h.id) = so.object_id
        join nearby.stars n on n.catalog_release_id = so.catalog_release_id
                           and n.source_catalog_id = so.source_catalog_id and n.source_row = so.source_row) x`
    expect(await total('/api/v1/stars?has_planets=true&limit=1')).toBe(hosts)
  })

  it('derives absolute magnitude as G + 5 log10(parallax / mas) - 10', async () => {
    const { body } = await api(`/api/v1/stars?distance_max=${enc('1.4 pc')}&limit=10`)
    const proxima = body.data.find((s: any) => s.source.catalog === 'cns5' && s.object?.canonical_name === 'Proxima Centauri')
    expect(proxima).toBeDefined()
    const { g_mag, absolute_g_mag } = proxima.photometry
    expect(absolute_g_mag.value).toBeCloseTo(g_mag.value + 5 * Math.log10(proxima.parallax.value) - 10, 9)
    expect(absolute_g_mag.parallax_uncertainty.value)
      .toBeCloseTo(5 / Math.LN10 * proxima.parallax.uncertainty.value / proxima.parallax.value, 12)
  })

  it("gives Sirius A CNS5's G and G - RP from Hipparcos, apart from Gaia's", async () => {
    const { body } = await api(`/api/v1/stars?distance_max=${enc('2.7 pc')}&limit=20`)
    const sirius = body.data.find((s: any) => s.designations.hip === 32349)
    expect(sirius).toBeDefined()
    const [row] = await database()<{ g: number; e_g: number; g_rp: number; e_g_rp: number }[]>`
      select "GHIPmag" as g, "e_GHIPmag" as e_g, "G-RPHIP" as g_rp, "e_G-RPHIP" as e_g_rp
      from cns5.stars where "HIP" = 32349`
    const ph = sirius.photometry
    expect(ph.g_mag).toBeNull()
    expect(ph.bp_rp).toBeNull()
    expect(ph.absolute_g_mag).toBeNull()
    expect(ph.g_mag_from_hip).toEqual({ value: row.g, unit: 'mag', uncertainty: { kind: 'symmetric', value: row.e_g } })
    expect(ph.g_rp_from_hip).toEqual({ value: row.g_rp, unit: 'mag', uncertainty: { kind: 'symmetric', value: row.e_g_rp } })
    const parallax = sirius.parallax
    const term = 5 / Math.LN10 * parallax.uncertainty.value / parallax.value
    expect(ph.absolute_g_mag_from_hip.value).toBeCloseTo(row.g + 5 * Math.log10(parallax.value) - 10, 9)
    expect(ph.absolute_g_mag_from_hip.parallax_uncertainty.value).toBeCloseTo(term, 12)
    expect(ph.absolute_g_mag_from_hip.uncertainty.value).toBeCloseTo(Math.hypot(row.e_g, term), 12)
  })

  it('gives the Hipparcos-based G only where there is no Gaia G', async () => {
    const [{ both }] = await database()<{ both: number }[]>`
      select count(*)::int as both from nearby.stars where g_mag is not null and g_mag_from_hip is not null`
    expect(both).toBe(0)
  })

  it('pages through the same stars as one large page, sorted by magnitude', async () => {
    const query = `/api/v1/stars?distance_max=${enc('20 pc')}&sort=g_mag`
    const paged = await allPages(`${query}&limit=333`)
    const keys = paged.items.map((s: any) => `${s.source.catalog}:${s.source.record}`)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.length).toBe(paged.totals[0])
    const mags = paged.items.map((s: any) => s.photometry.g_mag?.value).filter((v: number | undefined) => v !== undefined)
    expect(mags).toEqual([...mags].sort((a, b) => a - b))
  })
})
