// GET /stars/all: every row of the nearby-stars table once, as an Arrow stream, with the
// values SQL gives for each.
import { tableFromIPC, type Table } from 'apache-arrow'
import { exports } from 'cloudflare:workers'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { TEST_KEY } from '../fixture-keys.ts'
import { closeDatabase, database, describeWithDatabase, withKey } from '../helpers.ts'

afterAll(closeDatabase)

describeWithDatabase('GET /stars/all', () => {
  let table: Table
  let contentType: string | null

  beforeAll(async () => {
    const res = await exports.default.fetch(new Request('https://api.test/api/v1/stars/all', withKey(TEST_KEY)))
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(res.status, new TextDecoder().decode(bytes.slice(0, 500))).toBe(200)
    contentType = res.headers.get('content-type')
    table = tableFromIPC(bytes)
  }, 120_000)

  it('is an Arrow stream with the documented columns, units and catalogs', () => {
    expect(contentType).toBe('application/vnd.apache.arrow.stream')
    expect(table.schema.fields.map((f) => f.name)).toEqual([
      'catalog', 'record', 'x', 'y', 'z', 'bp_rp', 'absolute_g_mag', 'parallax_over_error', 'planet_count',
      'gj', 'component', 'hip', 'name', 'g_rp_from_hip', 'absolute_g_mag_from_hip',
    ])
    const unit = (name: string) => table.schema.fields.find((f) => f.name === name)?.metadata.get('unit')
    expect([unit('x'), unit('bp_rp'), unit('record')]).toEqual(['pc', 'mag', undefined])
    const catalogs = JSON.parse(table.schema.metadata.get('catalogs') ?? '[]').map((c: { id: string }) => c.id)
    expect(catalogs).toEqual(expect.arrayContaining(['cns5', 'gcns', 'nasa-exoplanet-archive', 'simbad']))
    expect(table.schema.metadata.get('api_version')).toBe('v1')
  })

  it('holds every row of the table once', async () => {
    const [{ n }] = await database()<{ n: number }[]>`select count(*)::int as n from nearby.stars`
    expect(table.numRows).toBe(n)
    const catalog = table.getChild('catalog')!
    const record = table.getChild('record')!
    const keys = new Set<string>()
    for (let i = 0; i < table.numRows; i++) keys.add(`${catalog.get(i)}:${record.get(i)}`)
    expect(keys.size).toBe(n)
  })

  it('gives each row the values SQL gives, to float32', async () => {
    const rows = await database()<{
      catalog: string; record: string; x: number; y: number; z: number; bp_rp: number | null
      absolute_g_mag: number | null; poe: number | null; gj: string | null; hip: number | null
    }[]>`
      select source_catalog_id as catalog,
             (case when source_catalog_id = 'cns5' then cns5_id::bigint else gaia_dr3_source_id end)::text as record,
             x_pc as x, y_pc as y, z_pc as z, round((bp_mag - rp_mag) * 1e9) / 1e9 as bp_rp,
             case when parallax_mas > 0 then g_mag + 5 * log(parallax_mas) - 10 end as absolute_g_mag,
             parallax_mas / nullif(parallax_error_mas, 0) as poe, gj, hip
      from nearby.stars order by source_catalog_id, source_row`
    const column = (name: string) => table.getChild(name)!
    const close = (actual: number | null, expected: number | null) =>
      expected === null ? actual === null : actual !== null && Math.abs(actual - expected) <= Math.abs(expected) * 1e-6 + 1e-6
    // Every 97th row, CNS5 and GCNS alike, and the first and last.
    for (let i = 0; i < rows.length; i += i === 0 ? 1 : i + 97 < rows.length ? 97 : Math.max(1, rows.length - 1 - i)) {
      const r = rows[i]
      const where = `row ${i} (${r.catalog}:${r.record})`
      expect(`${column('catalog').get(i)}:${column('record').get(i)}`, where).toBe(`${r.catalog}:${r.record}`)
      for (const [name, value] of [['x', r.x], ['y', r.y], ['z', r.z], ['bp_rp', r.bp_rp],
        ['absolute_g_mag', r.absolute_g_mag], ['parallax_over_error', r.poe]] as const) {
        expect(close(column(name).get(i), value), `${where} ${name}: ${column(name).get(i)} vs ${value}`).toBe(true)
      }
      expect(column('gj').get(i), where).toBe(r.gj)
      expect(column('hip').get(i), where).toBe(r.hip)
      if (i === rows.length - 1) break
    }
  })

  it("gives the Hipparcos-based values on exactly the rows SQL does", async () => {
    const rows = await database()<{ i: number; g_rp: number | null; absolute_g: number | null }[]>`
      select i, g_rp_from_hip as g_rp,
             case when parallax_mas > 0 then g_mag_from_hip + 5 * log(parallax_mas) - 10 end as absolute_g
      from (select *, (row_number() over (order by source_catalog_id, source_row))::int - 1 as i
            from nearby.stars) n
      where g_rp_from_hip is not null or g_mag_from_hip is not null`
    expect(rows.length).toBeGreaterThan(0)
    const g_rp = table.getChild('g_rp_from_hip')!
    const absolute = table.getChild('absolute_g_mag_from_hip')!
    const close = (actual: number | null, expected: number | null) =>
      expected === null ? actual === null : actual !== null && Math.abs(actual - expected) <= Math.abs(expected) * 1e-6 + 1e-6
    for (const r of rows) {
      expect(close(g_rp.get(r.i), r.g_rp), `row ${r.i} g_rp_from_hip`).toBe(true)
      expect(close(absolute.get(r.i), r.absolute_g), `row ${r.i} absolute_g_mag_from_hip`).toBe(true)
    }
    expect(g_rp.nullCount).toBe(table.numRows - rows.filter((r) => r.g_rp !== null).length)
    expect(absolute.nullCount).toBe(table.numRows - rows.filter((r) => r.absolute_g !== null).length)
  })

  it('names each star as its object is named, as GET /stars does', async () => {
    const named = await database()<{ key: string; name: string }[]>`
      select distinct on (n.source_catalog_id, n.source_row)
             n.source_catalog_id || ':' ||
             (case when n.source_catalog_id = 'cns5' then n.cns5_id::bigint else n.gaia_dr3_source_id end)::text as key,
             o.canonical_name as name
      from nearby.stars n
      join nearby.star_objects so using (catalog_release_id, source_catalog_id, source_row)
      join astronomical_objects m on m.id = so.object_id
      join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
      order by n.source_catalog_id, n.source_row, so.rank, o.id`
    const expected = new Map(named.map((r) => [r.key, r.name]))
    const catalog = table.getChild('catalog')!
    const record = table.getChild('record')!
    const name = table.getChild('name')!
    let count = 0
    for (let i = 0; i < table.numRows; i++) {
      const key = `${catalog.get(i)}:${record.get(i)}`
      expect(name.get(i), key).toBe(expected.get(key) ?? null)
      if (name.get(i) !== null) count++
    }
    expect(count).toBe(expected.size)
  }, 120_000)

  it('counts each planet host\'s planets, as GET /stars does', async () => {
    const hosts = await database()<{ key: string; planets: number }[]>`
      with hosts as (
        select coalesce(m.merged_into, m.id) as id, count(*)::int as planets
        from object_relations x join astronomical_objects m on m.id = x.related_object_id
        -- The NASA Exoplanet Archive's planets only, as planet_count is documented.
        where x.relation = 'orbits' and x.source_catalog_id = 'nasa-exoplanet-archive' group by 1
      )
      select n.source_catalog_id || ':' ||
             (case when n.source_catalog_id = 'cns5' then n.cns5_id::bigint else n.gaia_dr3_source_id end)::text as key,
             max(h.planets)::int as planets
      from nearby.stars n
      join nearby.star_objects so using (catalog_release_id, source_catalog_id, source_row)
      join hosts h on h.id = so.object_id
      group by 1`
    const counted = new Map<string, number>()
    const catalog = table.getChild('catalog')!
    const record = table.getChild('record')!
    const planets = table.getChild('planet_count')!
    for (let i = 0; i < table.numRows; i++) {
      const n = planets.get(i)
      if (n > 0) counted.set(`${catalog.get(i)}:${record.get(i)}`, n)
    }
    expect(hosts.length).toBeGreaterThan(0)
    expect(counted).toEqual(new Map(hosts.map((h) => [h.key, h.planets])))
  })
})
