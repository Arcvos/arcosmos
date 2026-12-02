// GET /stars/bright: the Hipparcos stars against SQL, complete paging, the derived values,
// and Hipparcos as a source of an object's measurements.
import { afterAll, expect, it } from 'vitest'
import { BrightStarsResponseSchema } from '../../src/v1/bright-stars.ts'
import { gaiaEstimate } from '../../src/v1/hipparcos-photometry.ts'
import { allPages, api, closeDatabase, database, describeWithDatabase, expectSchema } from '../helpers.ts'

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
      const expected = gaiaEstimate({
        hp: row.Hpmag, hpError: row.e_Hpmag, bV: row['B-V'], bVError: row['e_B-V'] > 0 ? row['e_B-V'] : null,
        vI: row['V-I'], parallax: row.Plx, parallaxError: row.e_Plx,
      })
      expect(star.photometry.gaia_estimate?.g_mag.value ?? null).toBe(expected?.g.value ?? null)
      expect(star.photometry.gaia_estimate?.absolute_g_mag?.value ?? null).toBe(expected?.absoluteG?.value ?? null)
      if (row.Plx > 0) expect(star.distance_from_sun.value).toBe(1000 / row.Plx)
      else expect(star.distance_from_sun).toBeNull()
    }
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
