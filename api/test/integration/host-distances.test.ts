// A planet host's distance by Gaia DR4's parallax, from ingestion's copy (planet_host_dr4,
// db/migrations/0033). Each test has a temporary copy of its own, which no other test sees.
import { env } from 'cloudflare:workers'
import postgres from 'postgres'
import { expect, it } from 'vitest'
import type { Sql } from '../../src/db.ts'
import { hostDistances } from '../../src/v1/distances.ts'
import { describeWithDatabase } from '../helpers.ts'

/** A host nothing in PostgreSQL gives a usable parallax, with one Gaia DR3 source. */
interface Host { host: string; source: string }

const ROW = {
  parallax: 10, parallax_error: 0.1, astrometry_origin: null, unreliable_astrometry: false,
  ra: 150, dec: 20, phot_g_mean_mag: 12,
}
const DR3 = { dr3_ra: 150, dr3_dec: 20, dr3_pmra: 0, dr3_pmdec: 0, dr3_parallax: 10, dr3_phot_g_mean_mag: 12 }

/** Runs `fn` on a connection of its own, where a temporary table stands in for the copy. */
async function apart(fn: (sql: Sql, unsettled: Host) => Promise<void>): Promise<void> {
  const sql: Sql = postgres(env.DATABASE_URL!, { max: 1, fetch_types: false, onnotice: () => {} })
  try {
    // Found before the real one, by this connection alone.
    await sql`create temp table planet_host_dr4 (like public.planet_host_dr4)`
    const published = [...await hostDistances(sql)].filter(([, d]) => d?.method === 'published_distance').map(([host]) => `host:${host}`)
    const [unsettled] = await sql<Host[]>`
      select substr(min(h.record_key), 6) as host, substring(min(s.id) from '[0-9]+$') as source
      from object_catalog_records h
      join object_catalog_records r on r.object_id = h.object_id and r.catalog_id = 'simbad'
      join simbad.ident s on s.namespace = 'gaia_dr3'
       and s.oidref = case when r.catalog_id = 'simbad' then r.record_key::bigint end
      where h.record_key in ${sql(published)}
      group by h.object_id having count(distinct s.id) = 1
      order by 1 limit 1`
    expect(unsettled, 'a host only the archive places').toBeDefined()
    await fn(sql, unsettled!)
  } finally {
    await sql.end()
  }
}

const write = (sql: Sql, row: Record<string, unknown>) => sql`insert into planet_host_dr4 ${sql({ builds: 'test', ...row })}`
const placed = async (sql: Sql, { host }: Host) => (await hostDistances(sql, [host])).get(host)

describeWithDatabase("a planet host's Gaia DR4 parallax", () => {
  it('places a host nothing else does, in a page and among every host', () => apart(async (sql, host) => {
    const before = await placed(sql, host)
    expect(before?.method).toBe('published_distance')
    await write(sql, { ...ROW, dr3_source_id: host.source, dr4_source_id: '123', found_by: 'dr3_neighbourhood' })
    const after = await placed(sql, host)
    expect(after).toMatchObject({
      value: 100, unit: 'pc', method: 'parallax',
      inputs: [{ quantity: 'parallax', value: 10, unit: 'mas', source: { catalog: 'gaia-dr4', record: '123' } }],
    })
    expect(after?.uncertainty).toMatchObject({ kind: 'symmetric', value: expect.closeTo(1, 6) })
    expect((await hostDistances(sql)).get(host.host)).toEqual(after)
  }))

  it("takes a source of the same number only where it's in the same place", () => apart(async (sql, host) => {
    const same = { ...ROW, ...DR3, dr3_source_id: host.source, dr4_source_id: host.source, found_by: 'same_source_id' }
    await write(sql, { ...same, dr3_ra: 150.01 })
    expect((await placed(sql, host))?.method).toBe('published_distance')
    await sql`delete from planet_host_dr4`
    await write(sql, same)
    expect((await placed(sql, host))?.value).toBe(100)
  }))

  it('passes over a parallax under 5 sigma, and a source with no DR4 one', () => apart(async (sql, host) => {
    await write(sql, { ...ROW, parallax_error: 3, dr3_source_id: host.source, dr4_source_id: '123', found_by: 'dr3_neighbourhood' })
    expect((await placed(sql, host))?.method).toBe('published_distance')
    await sql`delete from planet_host_dr4`
    await write(sql, { dr3_source_id: host.source })
    expect((await placed(sql, host))?.method).toBe('published_distance')
  }))
})
