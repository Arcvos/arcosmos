// 3D nearby search, distances and cone search, against the loaded database. Cone results
// are compared with a brute-force scan of every position, computed here.
import { afterAll, beforeAll, expect, it } from 'vitest'
import { ObjectConeResponseSchema, SkyConeResponseSchema } from '../../src/v1/cone.ts'
import { DistanceBetweenResponseSchema, NearbyResponseSchema, OutsideCoverageSchema, PointNearbyResponseSchema } from '../../src/v1/schemas.ts'
import { allPages, api, closeDatabase, database, describeWithDatabase, expectSchema } from '../helpers.ts'

const enc = encodeURIComponent
const idOf = async (name: string): Promise<string> => (await api(`/api/v1/objects/${enc(name)}`)).body.data.id
/** A nearby star's row: catalog and record. */
const starKey = (s: any) => `${s.source.catalog}:${s.source.record}`

afterAll(closeDatabase)

describeWithDatabase('nearby stars', () => {
  it('finds Proxima and alpha Cen A nearest the Sun', async () => {
    const { status, body } = await api(`/api/v1/objects/Sun/nearby?radius=${enc('5 ly')}`)
    expect(status).toBe(200)
    expectSchema(NearbyResponseSchema, body)
    const [first, second] = body.data
    expect(first.object.id).toBe(await idOf('Proxima Centauri'))
    expect(first.distance.value).toBeCloseTo(1.302, 3)
    expect(second.object.id).toBe(await idOf('alf Cen A'))
    expect(second.distance.value).toBeCloseTo(1.325, 3)
  })

  it('pages through the same stars as one large page, each once', async () => {
    const paged = await allPages(`/api/v1/objects/Sun/nearby?radius=${enc('20 ly')}&limit=7`)
    const single = (await api(`/api/v1/objects/Sun/nearby?radius=${enc('20 ly')}&limit=1000`)).body
    expect(paged.items.map(starKey)).toEqual(single.data.map(starKey))
    expect(new Set(paged.items.map(starKey)).size).toBe(paged.items.length)
    expect(paged.items.length).toBe(single.metadata.page.total)
  })

  it('gives each star the photometry GET /stars gives it', async () => {
    // Around the Sun, the sphere is the same set of stars as /stars bounded by distance.
    const near = (await api(`/api/v1/objects/Sun/nearby?radius=${enc('20 ly')}&limit=1000`)).body
    const stars = (await api(`/api/v1/stars?distance_max=${enc('20 ly')}&limit=1000`)).body
    const photometryOf = new Map(stars.data.map((s: any) => [starKey(s), s.photometry]))
    expect(near.data.length).toBeGreaterThan(100)
    for (const star of near.data) expect(star.photometry, starKey(star)).toEqual(photometryOf.get(starKey(star)))
    // Both kinds of row: CNS5's G carries its error, and some star has no Gaia G.
    expect(near.data.some((s: any) => s.photometry.g_mag?.uncertainty)).toBe(true)
    expect(near.data.some((s: any) => s.photometry.g_mag === null)).toBe(true)
  })

  it('agrees with itself on planets: has_planets=true returns exactly the stars with planet_count > 0', async () => {
    const all = (await api(`/api/v1/objects/Sun/nearby?radius=${enc('20 ly')}&limit=1000`)).body
    const hosts = (await api(`/api/v1/objects/Sun/nearby?radius=${enc('20 ly')}&has_planets=true&limit=1000`)).body
    expect(hosts.data.map(starKey)).toEqual(all.data.filter((s: any) => s.planet_count > 0).map(starKey))
  })

  it('counts the planets of a host found only through SIMBAD\'s Gaia identifier (DMPP-3 A)', async () => {
    const center = (await api(`/api/v1/objects/DMPP-3%20A/nearby?radius=${enc('1 pc')}`)).body.metadata.center
    const { body } = await api(`/api/v1/sky/nearby?ra=${center.position.ra}&dec=${center.position.dec}`
      + `&distance=${enc(`${center.distance_from_sun.value} pc`)}&radius=${enc('0.01 pc')}`)
    expectSchema(PointNearbyResponseSchema, body)
    expect(body.data[0].planet_count).toBeGreaterThanOrEqual(1)
  })

  it('centers on a planet\'s host star, and answers 422 outside the table', async () => {
    const planet = (await api(`/api/v1/objects/TRAPPIST-1%20e/nearby?radius=${enc('1 pc')}`)).body
    expect(planet.metadata.center.via).toBe('host_star')
    const { status, body } = await api(`/api/v1/objects/Betelgeuse/nearby?radius=${enc('1 pc')}`)
    expect(status).toBe(422)
    expectSchema(OutsideCoverageSchema, body)
  })

  it('measures the distance between two stars, with an uncertainty', async () => {
    const { body } = await api('/api/v1/objects/Proxima%20Centauri/distance/alf%20Cen%20A')
    expectSchema(DistanceBetweenResponseSchema, body)
    expect(body.data.distance.value).toBeCloseTo(0.0553, 3)
    expect(body.data.distance.uncertainty.value).toBeGreaterThan(0)
  })

  it('rejects a cursor edited to an impossible row', async () => {
    const first = (await api(`/api/v1/objects/Sun/nearby?radius=${enc('5 pc')}&limit=2`)).body
    const cursor = JSON.parse(atob(first.metadata.page.next_cursor.replace(/-/g, '+').replace(/_/g, '/')))
    const edited = btoa(JSON.stringify({ ...cursor, after: [1, 'cns5', 3_000_000_000] })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const { status } = await api(`/api/v1/objects/Sun/nearby?radius=${enc('5 pc')}&limit=2&cursor=${edited}`)
    expect(status).toBe(400)
  })
})

interface Cone { name: string; ra: number; dec: number; radius: string; radiusDeg: number }

const SEP = (ra: number, dec: number, raCol: string, decCol: string) => `degrees(2 * asin(least(1, sqrt(
  power(sin(radians(${decCol} - ${dec}) / 2), 2)
  + cos(radians(${decCol})) * cos(radians(${dec})) * power(sin(radians(${raCol} - ${ra}) / 2), 2)))))`

describeWithDatabase('cone search', () => {
  const cones: Cone[] = [
    { name: 'M 31 nucleus', ra: 10.684708, dec: 41.26875, radius: '5 arcmin', radiusDeg: 5 / 60 },
    { name: 'a dense LMC field', ra: 80.894167, dec: -69.756111, radius: '3 arcmin', radiusDeg: 3 / 60 },
    { name: 'across RA 0/360', ra: 359.95, dec: 10, radius: '20 arcmin', radiusDeg: 20 / 60 },
    { name: 'near the north pole', ra: 123.4, dec: 89.7, radius: '0.5 deg', radiusDeg: 0.5 },
  ]
  const expected = new Map<string, string[]>()

  beforeAll(async () => {
    const db = database()
    // An object SIMBAD gives no hpx, and an object SIMBAD doesn't have at all.
    const [gap] = await db<{ ra: number; dec: number }[]>`
      select ra, dec from simbad.basic where hpx is null and ra is not null order by nbref desc nulls last, oid limit 1`
    const [own] = await db<{ ra: number; dec: number }[]>`
      select ra_deg as ra, dec_deg as dec from sky_index_fallback where simbad_oid is null order by object_id limit 1`
    cones.push({ name: 'around an object with no SIMBAD hpx', ra: gap.ra, dec: gap.dec, radius: '2 arcmin', radiusDeg: 2 / 60 })
    cones.push({ name: 'around an object SIMBAD doesn\'t have', ra: own.ra, dec: own.dec, radius: '30 arcsec', radiusDeg: 30 / 3600 })

    // Brute force: one scan of every SIMBAD position, then the fallback's own rows.
    const tests = cones.map((c) => `${SEP(c.ra, c.dec, 'ra', 'dec')} <= ${c.radiusDeg}`)
    const rows = await db.unsafe<Record<string, unknown>[]>(
      `select oid::text as oid, ${tests.map((t, i) => `(${t}) as in${i}`).join(', ')}
       from simbad.basic where ra is not null and (${tests.join(' or ')})`)
    for (const [i, cone] of cones.entries()) {
      const keys = rows.filter((r) => r[`in${i}`]).map((r) => `s:${r.oid}`)
      const own = await db.unsafe<{ key: string }[]>(
        `select 'o:' || object_id as key from sky_index_fallback
         where simbad_oid is null and ${SEP(cone.ra, cone.dec, 'ra_deg', 'dec_deg')} <= ${cone.radiusDeg}`)
      expected.set(cone.name, [...keys, ...own.map((r) => r.key)].sort())
    }
  })

  it('returns exactly the positions a brute-force scan finds, nearest first, for every test cone', async () => {
    for (const cone of cones) {
      const { items, totals } = await allPages(`/api/v1/sky/cone?ra=${cone.ra}&dec=${cone.dec}&radius=${enc(cone.radius)}&limit=97`)
      const keys = items.map((m: any) => (m.source.record !== undefined ? `s:${m.source.record}` : `o:${m.object.id}`))
      expect(new Set(keys).size, `${cone.name}: duplicates`).toBe(keys.length)
      expect([...keys].sort(), cone.name).toEqual(expected.get(cone.name))
      expect(totals[0], cone.name).toBe(keys.length)
      const separations = items.map((m: any) => m.separation.value)
      expect(separations, `${cone.name}: order`).toEqual([...separations].sort((a, b) => a - b))
    }
  })

  it('matches its schema', async () => {
    const { body } = await api(`/api/v1/sky/cone?ra=10.684708&dec=41.26875&radius=${enc('1 arcmin')}`)
    expectSchema(SkyConeResponseSchema, body)
  })

  it('draws an object\'s cone on its SIMBAD position and leaves the object out', async () => {
    const proxima = await idOf('Proxima Centauri')
    const { body } = await api(`/api/v1/objects/Proxima%20Centauri/cone?radius=${enc('2 arcmin')}`)
    expectSchema(ObjectConeResponseSchema, body)
    expect(body.metadata.center.source.catalog).toBe('simbad')
    expect(body.data.map((m: any) => m.object.id)).not.toContain(proxima)
    // Its planets share its SIMBAD position (J2000); a center at another epoch would put them
    // a minute of arc away.
    const planets = body.data.filter((m: any) => m.object.object_type === 'planet')
    expect(planets.length).toBeGreaterThan(0)
    for (const p of planets) expect(p.separation.value).toBeLessThan(0.1)
  })
})
