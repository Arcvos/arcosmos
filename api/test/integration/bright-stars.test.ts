// GET /stars/bright: the Hipparcos stars against SQL, complete paging, the derived values,
// and Hipparcos as a source of an object's measurements.
import { afterAll, expect, it } from 'vitest'
import { BrightStarsResponseSchema } from '../../src/v1/bright-stars.ts'
import { HP_SATURATED_BELOW, gaiaEstimate } from '../../src/v1/hipparcos-photometry.ts'
import { allPages, api, closeDatabase, database, describeWithDatabase, expectSchema, NO_FLUX, skipWithoutFullData } from '../helpers.ts'

const enc = encodeURIComponent
const BRIGHT = `/api/v1/stars/bright?hp_mag_max=${enc('3 mag')}`

afterAll(closeDatabase)

describeWithDatabase('GET /stars/bright', () => {
  it('matches its schema', async () => {
    const { status, body } = await api(`${BRIGHT}&limit=20`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(BrightStarsResponseSchema, body)
    expect(body.metadata.catalogs.map((c: any) => c.id)).toContain('hipparcos')
    expect(body.metadata.query.hp_mag_max).toEqual({ value: 3, unit: 'mag', mag: 3 })
  })

  it('lists what SQL lists, brightest first, each star once', async () => {
    const rows = await database()<{ hip: number }[]>`
      select "HIP" as hip from hipparcos.stars where "Hpmag" <= 3 order by "Hpmag", "HIP"`
    const { items, totals } = await allPages(`${BRIGHT}&limit=40`)
    expect(items.map((s: any) => s.hip)).toEqual(rows.map((r) => r.hip))
    expect(new Set(totals)).toEqual(new Set([rows.length]))
    const [{ n }] = await database()<{ n: number }[]>`select count(*)::int as n from hipparcos.stars`
    const { body } = await api('/api/v1/stars/bright?limit=1')
    expect(body.metadata.page.total).toBe(n)
  })

  it('gives each value as published and the estimate derived from it', async () => {
    const { items } = await allPages(`${BRIGHT}&limit=1000`)
    const rows = await database()<any[]>`select * from hipparcos.stars where "Hpmag" <= 3`
    const byHip = new Map(rows.map((r) => [r.HIP, r]))
    for (const star of items) {
      const row = byHip.get(star.hip)
      expect(star.parallax).toEqual({ value: row.Plx, unit: 'mas', uncertainty: { kind: 'symmetric', value: row.e_Plx } })
      expect(star.photometry.hp_mag.value).toBe(row.Hpmag)
      expect(star.photometry.b_v?.value ?? null).toBe(row['B-V'])
      expect(star.photometry.v_i?.value ?? null).toBe(row['V-I'])
      expect(star.position.ra).toBeCloseTo(row.RArad * 180 / Math.PI, 10)
      expect(star.source.record).toBe(String(row.HIP))
      // The absolute G is at the star's distance, whatever it came from, and a saturated star's
      // G is from its V.
      const distance = star.distance_from_sun
      const v = star.photometry.v_mag
      if (row.Hpmag >= HP_SATURATED_BELOW) expect(v).toBeNull()
      const expected = gaiaEstimate({
        hp: row.Hpmag, hpError: row.e_Hpmag, bV: row['B-V'], bVError: row['e_B-V'] > 0 ? row['e_B-V'] : null,
        vI: row['V-I'], distance: distance?.value ?? null, distanceError: distance?.uncertainty?.value ?? null,
        v: v && { value: v.value, error: v.uncertainty?.value ?? null },
      })
      expect(star.photometry.gaia_estimate?.g_mag.from ?? null).toBe(expected?.g.from ?? null)
      expect(star.photometry.gaia_estimate?.g_mag.value ?? null).toBe(expected?.g.value ?? null)
      expect(star.photometry.gaia_estimate?.absolute_g_mag?.value ?? null).toBe(expected?.absoluteG?.value ?? null)
      // A star with no object is placed by its Hipparcos parallax, at 5 sigma or better.
      if (!star.object) {
        if (row.Plx > 0 && row.Plx >= 5 * row.e_Plx) {
          expect(distance).toMatchObject({ quantity: 'distance', value: 1000 / row.Plx, unit: 'pc', method: 'parallax' })
          expect(distance.inputs[0].source).toEqual(star.source)
        } else {
          expect(distance).toBeNull()
        }
      }
    }
  })

  it('gives each star the distance its object\'s page gives it', async () => {
    const { items } = await allPages(`${BRIGHT}&limit=1000`)
    const objects = items.filter((s: any) => s.object)
    expect(objects.length).toBeGreaterThan(150)
    for (let i = 0; i < objects.length; i += 10) {
      await Promise.all(objects.slice(i, i + 10).map(async (star: any) => {
        const { status, body } = await api(`/api/v1/objects/${star.object.id}`)
        expect(status).toBe(200)
        const own = body.data.derived.find((d: any) => d.quantity === 'distance') ?? null
        expect(star.distance_from_sun, star.object.canonical_name).toEqual(own)
      }))
    }
  })

  /** Sirius and Canopus, the stars Hipparcos saturated on, whether or not their V is loaded. */
  async function saturated() {
    const { body } = await api(`/api/v1/stars/bright?hp_mag_max=${enc(`${HP_SATURATED_BELOW} mag`)}`)
    expect(body.data.map((s: any) => s.hip).sort()).toEqual([30438, 32349])
    return body
  }

  /** SIMBAD's V of each saturated star, or null where simbad.flux isn't loaded. */
  async function publishedV() {
    const sql = database()
    const [{ loaded }] = await sql<{ loaded: boolean }[]>`select to_regclass('simbad.flux') is not null as loaded`
    if (!loaded) return null
    return sql<{ hip: number; flux: number }[]>`
      select h."HIP" as hip, f.flux
      from hipparcos.stars h
      join object_catalog_records hr on hr.catalog_id = 'hipparcos' and hr.record_key = h."HIP"::text
      join object_catalog_records sr on sr.object_id = hr.object_id and sr.catalog_id = 'simbad'
      join simbad.flux f on f.oidref = sr.record_key::bigint and f.filter = 'V'
      where h."Hpmag" < ${HP_SATURATED_BELOW}`
  }

  it('gives a V to the saturated stars SIMBAD gives one, and to no other', async () => {
    const rows = (await publishedV()) ?? []
    for (const star of (await saturated()).data) {
      if (!rows.some((r) => r.hip === star.hip)) expect(star.photometry.v_mag).toBeNull()
    }
  })

  it('takes the saturated stars\' G from SIMBAD\'s V, where SIMBAD\'s magnitudes are loaded', async (ctx) => {
    const rows = await publishedV()
    if (!rows) return skipWithoutFullData(ctx, NO_FLUX)
    const body = await saturated()
    for (const { hip, flux } of rows) {
      const star = body.data.find((s: any) => s.hip === hip)
      expect(star.photometry.v_mag).toMatchObject({ value: flux, unit: 'mag', source: { catalog: 'simbad' } })
      expect(star.photometry.gaia_estimate.g_mag.from).toBe('v')
      expect(body.metadata.catalogs.map((c: any) => c.id)).toContain('simbad')
    }
    // Sirius's G from V is far brighter than its Hp: Hipparcos counted too few of its photons.
    const sirius = body.data.find((s: any) => s.hip === 32349)
    if (sirius.photometry.v_mag) expect(sirius.photometry.gaia_estimate.g_mag.value).toBeLessThan(-1.4)
  })

  it('places Betelgeuse at the literature compilation\'s parallax, not Hipparcos\'s', async () => {
    const { body } = await api(`${BRIGHT}&limit=1000`)
    const betelgeuse = body.data.find((s: any) => s.hip === 27989)
    const [input] = betelgeuse.distance_from_sun.inputs
    expect(input).toMatchObject({ quantity: 'parallax', unit: 'mas', source: { catalog: 'literature' } })
    expect(betelgeuse.distance_from_sun.value).toBe(1000 / input.value)
    expect(betelgeuse.distance_from_sun.value).not.toBe(1000 / betelgeuse.parallax.value)
    expect(body.metadata.catalogs.map((c: any) => c.id)).toContain('literature')
  })

  it('names the stars and finds those the nearby-stars table also holds', async () => {
    const { items } = await allPages(`${BRIGHT}&limit=1000`)
    const named = new Map(items.filter((s: any) => s.object).map((s: any) => [s.object.canonical_name, s]))
    // Supergiants far beyond the nearby-stars table.
    for (const name of ['Betelgeuse', 'Rigel', 'Antares', 'Deneb']) {
      const star: any = named.get(name)
      expect(star, name).toBeDefined()
      expect(star.nearby_star, name).toBeNull()
      expect(star.photometry.gaia_estimate.absolute_g_mag.value, name).toBeLessThan(-4)
    }
    // Sirius is 2.6 pc away, so CNS5 has it too.
    const sirius = items.find((s: any) => s.hip === 32349)
    expect(sirius.nearby_star?.catalog).toBe('cns5')
    // Every link is to a row the table has, and no row is named twice.
    const links = items.filter((s: any) => s.nearby_star).map((s: any) => `${s.nearby_star.catalog}:${s.nearby_star.record}`)
    expect(new Set(links).size).toBe(links.length)
  })

  it('refuses a cursor from another list', async () => {
    const { body } = await api(`${BRIGHT}&limit=5`)
    const cursor = enc(body.metadata.page.next_cursor)
    const other = await api(`/api/v1/stars/bright?hp_mag_max=${enc('2 mag')}&cursor=${cursor}`)
    expect(other.status).toBe(400)
    expect(other.body.error.details.issues[0].path).toBe('cursor')
  })
})

describeWithDatabase('Hipparcos measurements of an object', () => {
  it('lists Hipparcos as a source for Betelgeuse, as published', async () => {
    const { status, body } = await api('/api/v1/objects/Betelgeuse')
    expect(status).toBe(200)
    const [row] = await database()<any[]>`select * from hipparcos.stars where "HIP" = 27989`
    const own = body.data.measurements.filter((m: any) => m.source.catalog === 'hipparcos')
    const value = (quantity: string) => own.find((m: any) => m.quantity === quantity)
    expect(value('parallax')).toMatchObject({ value: row.Plx, unit: 'mas', uncertainty: { kind: 'symmetric', value: row.e_Plx } })
    expect(value('magnitude_hipparcos_hp').value).toBe(row.Hpmag)
    expect(value('color_johnson_b_v').value).toBe(row['B-V'])
    expect(value('color_cousins_v_i').value).toBe(row['V-I'])
    expect(own.every((m: any) => m.source.record === '27989')).toBe(true)
  })

  it('serves the record as published', async () => {
    const { status, body } = await api('/api/v1/catalogs/hipparcos/records/27989')
    expect(status).toBe(200)
    expect(JSON.stringify(body.data)).toContain('6.55')
  })
})
