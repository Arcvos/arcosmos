// The tile reader's cone, a page at a time (GaiaCatalog.coneScan), on the fixture build of
// real Gaia DR3 rows: every source within the radius once, in one fixed order, however the
// pages are cut.
import { describe, expect, it } from 'vitest'
import { ConeCursorError, GaiaCatalog, type ConePosition, type ConeScanQuery } from '../../src/gaia/catalog.ts'
import { coneFilter } from '../../src/v1/catalog-cone.ts'
import { MAGNITUDE, parseQuantity } from '../../src/v1/quantities.ts'
import { FIXTURE_PREFIX, PROXIMA_SOURCE, UNNAMED_SOURCE, fixtureStore } from '../gaia-fixture.ts'

const open = () => GaiaCatalog.open(fixtureStore(), FIXTURE_PREFIX)

/** A cone's pages, followed to the end: the rows' source ids in order, and how many pages it took. */
async function allPages(catalog: GaiaCatalog, query: Omit<ConeScanQuery, 'after'>) {
  const ids: string[] = []
  const groupsPerPage: number[] = []
  let after: ConePosition | null = null
  do {
    const page = await catalog.coneScan({ ...query, after })
    ids.push(...page.rows.map(({ row }) => String(row.source_id)))
    groupsPerPage.push(page.stats.rowGroupsRead)
    after = page.next
    if (groupsPerPage.length > 500) throw new Error('the cone never ends')
  } while (after)
  return { ids, groupsPerPage }
}

async function centerOn(catalog: GaiaCatalog, sourceId: bigint, radiusDeg: number) {
  const row = (await catalog.bySourceId(sourceId)).row!
  return { ra: row.ra as number, dec: row.dec as number, radiusDeg }
}

describe('a cone over the tiles, a page at a time', () => {
  it('finds what reading every row group finds', async () => {
    const catalog = await open()
    for (const source of [PROXIMA_SOURCE, UNNAMED_SOURCE]) {
      const center = await centerOn(catalog, source, 1)
      const { rows } = await catalog.coneSearch({ ...center, limit: 100_000 })
      const page = await catalog.coneScan({ ...center, limit: 100_000, maxGroups: 100_000, after: null })
      expect(page.next).toBeNull()
      expect(page.rows.map(({ row }) => String(row.source_id)).sort())
        .toEqual(rows.map((r) => String(r.source_id)).sort())
      expect(page.rows.length).toBeGreaterThan(3)
      for (const { separationDeg } of page.rows) expect(separationDeg).toBeLessThanOrEqual(1)
    }
  })

  it('gives every row once, in the same order, however the pages are cut', async () => {
    const catalog = await open()
    const center = await centerOn(catalog, PROXIMA_SOURCE, 1)
    const whole = await allPages(catalog, { ...center, limit: 100_000, maxGroups: 100_000 })
    expect(whole.groupsPerPage).toHaveLength(1)
    for (const [limit, maxGroups] of [[1, 100], [3, 100], [100, 1], [2, 1], [5, 2]]) {
      const paged = await allPages(catalog, { ...center, limit, maxGroups })
      expect(paged.ids, `limit ${limit}, ${maxGroups} groups a page`).toEqual(whole.ids)
      for (const groups of paged.groupsPerPage) expect(groups).toBeLessThanOrEqual(maxGroups)
    }
  })

  it('keeps only the rows a filter passes', async () => {
    const catalog = await open()
    const center = await centerOn(catalog, PROXIMA_SOURCE, 1)
    const all = await catalog.coneScan({ ...center, limit: 100_000, maxGroups: 100_000, after: null })
    const magnitudes = all.rows.map(({ row }) => row.phot_g_mean_mag).filter((g): g is number => typeof g === 'number')
    const median = [...magnitudes].sort((a, b) => a - b)[Math.floor(magnitudes.length / 2)]
    const max = parseQuantity(MAGNITUDE, `${median} mag`)!
    const filter = coneFilter({ min: null, max }, { min: null, max: null }, null)!
    expect(filter.columns).toEqual(['phot_g_mean_mag'])
    const bright = await catalog.coneScan({ ...center, limit: 100_000, maxGroups: 100_000, after: null, filter })
    const expected = all.rows.filter(({ row }) => typeof row.phot_g_mean_mag === 'number' && row.phot_g_mean_mag <= median)
    expect(bright.rows.map(({ row }) => row.source_id)).toEqual(expected.map(({ row }) => row.source_id))
    expect(bright.rows.length).toBeLessThan(all.rows.length)
  })

  it('refuses to resume in a tile the cone doesn\'t cover', async () => {
    const catalog = await open()
    const proxima = await centerOn(catalog, PROXIMA_SOURCE, 0.5)
    const elsewhere = await catalog.coneScan({ ...(await centerOn(catalog, UNNAMED_SOURCE, 0.5)), limit: 1, maxGroups: 1, after: null })
    expect(elsewhere.next).not.toBeNull()
    await expect(catalog.coneScan({ ...proxima, limit: 1, maxGroups: 1, after: elsewhere.next }))
      .rejects.toBeInstanceOf(ConeCursorError)
  })
})
