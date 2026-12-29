// GET /exoplanets/all: every planet of the archive's composite table once, as an Arrow
// stream, with the values, errors, limits and calculated flags SQL gives for each.
import { tableFromIPC, type Table } from 'apache-arrow'
import { exports } from 'cloudflare:workers'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { TEST_KEY } from '../fixture-keys.ts'
import { api, closeDatabase, database, describeWithDatabase, withKey } from '../helpers.ts'

afterAll(closeDatabase)

const QUANTITIES = {
  insolation_flux: 'pl_insol', host_effective_temperature: 'st_teff', host_log_luminosity: 'st_lum',
  semi_major_axis: 'pl_orbsmax', eccentricity: 'pl_orbeccen', orbital_period: 'pl_orbper', radius: 'pl_rade',
  mass: 'pl_bmasse', equilibrium_temperature: 'pl_eqt', distance: 'sy_dist',
} as const

describeWithDatabase('GET /exoplanets/all', () => {
  let table: Table
  let contentType: string | null

  beforeAll(async () => {
    const res = await exports.default.fetch(new Request('https://api.test/api/v1/exoplanets/all', withKey(TEST_KEY)))
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(res.status, new TextDecoder().decode(bytes.slice(0, 500))).toBe(200)
    contentType = res.headers.get('content-type')
    table = tableFromIPC(bytes)
  }, 60_000)

  const column = (name: string) => table.getChild(name)!

  it('is an Arrow stream with the documented columns, units and catalogs', () => {
    expect(contentType).toBe('application/vnd.apache.arrow.stream')
    expect(table.schema.fields.map((f) => f.name)).toEqual([
      'id', 'name', 'host_id', 'host_name',
      ...Object.keys(QUANTITIES).flatMap((q) =>
        [q, `${q}_error_plus`, `${q}_error_minus`, `${q}_limit`, `${q}_calculated`]),
      'mass_basis', 'discovery_method', 'discovery_year',
      'host_distance', 'host_distance_uncertainty', 'host_distance_method', 'host_distance_catalog',
    ])
    const unit = (name: string) => table.schema.fields.find((f) => f.name === name)?.metadata.get('unit')
    expect([unit('insolation_flux'), unit('host_log_luminosity'), unit('semi_major_axis'), unit('eccentricity'),
      unit('radius_error_plus')]).toEqual(['S_earth', 'log10(L_sun)', 'AU', undefined, 'R_earth'])
    const catalogs = JSON.parse(table.schema.metadata.get('catalogs') ?? '[]').map((c: { id: string }) => c.id)
    const drawnOn = new Set(['nasa-exoplanet-archive'])
    for (let i = 0; i < table.numRows; i++) if (column('host_distance_catalog').get(i)) drawnOn.add(column('host_distance_catalog').get(i))
    expect(drawnOn).toContain('simbad')
    expect([...catalogs].sort()).toEqual([...drawnOn].sort())
    expect(table.schema.metadata.get('api_version')).toBe('v1')
  })

  it('holds every planet once, in name order, with the values SQL gives, exactly', async () => {
    const rows = await database()<Record<string, any>[]>`
      select pl_name, hostname, pl_bmassprov, discoverymethod, disc_year, ${database()`,`.join(
        Object.values(QUANTITIES).flatMap((c) => [database()(c), database()(`${c}err1`), database()(`${c}err2`),
          database()(`${c}lim`), database()`coalesce(${database()(`${c}_reflink`)}, '') like '%refstr=CALCULATED_VALUE%' as ${database()(`${c}_calc`)}`]))}
      from nea.pscomppars order by pl_name collate "C"`
    expect(table.numRows).toBe(rows.length)
    const limitOf = (value: number | null, flag: number | null) =>
      value === null ? null : flag === 1 ? 'upper' : flag === -1 ? 'lower' : null
    rows.forEach((r, i) => {
      const where = `row ${i} (${r.pl_name})`
      expect(column('name').get(i), where).toBe(r.pl_name)
      expect(column('host_name').get(i), where).toBe(r.hostname)
      for (const [name, c] of Object.entries(QUANTITIES)) {
        expect(column(name).get(i), `${where} ${name}`).toBe(r[c])
        expect(column(`${name}_error_plus`).get(i), `${where} ${name} +`).toBe(r[`${c}err1`])
        expect(column(`${name}_error_minus`).get(i), `${where} ${name} -`).toBe(r[`${c}err2`])
        expect(column(`${name}_limit`).get(i), `${where} ${name} limit`).toBe(limitOf(r[c], r[`${c}lim`]))
        expect(column(`${name}_calculated`).get(i), `${where} ${name} calculated`).toBe(r[c] === null ? null : r[`${c}_calc`])
      }
      expect(column('discovery_year').get(i), where).toBe(r.disc_year)
    })
  })

  it("names masses and discovery methods as GET /exoplanets's filters do", async () => {
    const basis = column('mass_basis')
    const method = column('discovery_method')
    const seen = new Set<string>()
    for (let i = 0; i < table.numRows; i++) {
      if (column('mass').get(i) === null) expect(basis.get(i)).toBeNull()
      else seen.add(basis.get(i))
    }
    expect([...seen].sort()).toEqual(['mass', 'mass_radius_relation', 'msini'])
    // A mass from the mass-radius relation is one the archive calculated.
    for (let i = 0; i < table.numRows; i++) {
      if (basis.get(i) === 'mass_radius_relation') expect(column('mass_calculated').get(i)).toBe(true)
    }
    const [{ n }] = await database()<{ n: number }[]>`
      select count(*)::int as n from nea.pscomppars where discoverymethod = 'Radial Velocity'`
    let rv = 0
    for (let i = 0; i < table.numRows; i++) if (method.get(i) === 'radial_velocity') rv++
    expect(rv).toBe(n)
    expect(method.nullCount).toBe(0)
  })

  it('gives each planet and host the object ids GET /exoplanets gives', async () => {
    const { body } = await api('/api/v1/exoplanets?sort=name&limit=500')
    const index = new Map<string, number>()
    for (let i = 0; i < table.numRows; i++) index.set(column('name').get(i), i)
    let hosts = 0
    for (const planet of body.data) {
      const i = index.get(planet.name)!
      expect(column('id').get(i), planet.name).toBe(planet.object?.id ?? null)
      expect(column('host_id').get(i), planet.name).toBe(planet.host.object?.id ?? null)
      if (planet.host.object) hosts++
    }
    expect(hosts).toBeGreaterThan(400)
    expect(column('id').nullCount).toBe(0)
  })

  it('gives each host the derived distance GET /exoplanets gives', async () => {
    const { body } = await api('/api/v1/exoplanets?sort=host_distance&limit=500')
    const index = new Map<string, number>()
    for (let i = 0; i < table.numRows; i++) index.set(column('name').get(i), i)
    for (const planet of body.data) {
      const i = index.get(planet.name)!
      const d = planet.host_distance
      expect([column('host_distance').get(i), column('host_distance_uncertainty').get(i), column('host_distance_method').get(i),
        column('host_distance_catalog').get(i)], planet.name)
        .toEqual([d?.value ?? null, d?.uncertainty?.value ?? null, d?.method ?? null, d?.inputs[0].source.catalog ?? null])
    }
  })
})
