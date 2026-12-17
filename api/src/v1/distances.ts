// The distance from the Sun of many stored objects at once, exactly as GET /objects gives
// each in `derived` (derivedValues, distanceFromSun in derived.ts), for lists that place
// stars by it: GET /stars/bright. Their catalog records are read one query per table
// (readRecords), and Gaia DR4's parallaxes only for the objects whose distance they could
// change (distanceSettled), a few columns each.
import type { Sql } from '../db.ts'
import { derivedValues, distanceSettled } from './derived.ts'
import { GAIA_DR4, gaiaDesignationId, gaiaDr4Measurements } from './gaia-objects.ts'
import { gaia } from './gaia-sources.ts'
import { catalogInfo, readRecords } from './objects.ts'
import type { DerivedValue, Measurement, Source } from './schemas.ts'

/** How many of an object's Gaia DR3 sources have their DR4 counterparts read, as GET /objects reads them. */
const DR3_SOURCES_READ = 2

/** Each object's distance from the Sun, or null where it has none, by object id. */
export async function distancesOf(sql: Sql, objectIds: string[]): Promise<Map<string, DerivedValue | null>> {
  const ids = [...new Set(objectIds)]
  const distances = new Map<string, DerivedValue | null>()
  if (ids.length === 0) return distances
  const records = await sql<{ object_id: string; catalog_id: string; record_key: string; release: string | null }[]>`
    select r.object_id, r.catalog_id, r.record_key, a.release_identifier as release
    from object_catalog_records r
    left join catalog_releases a on a.catalog_id = r.catalog_id and a.status = 'active'
    where r.object_id in ${sql(ids)}
    order by r.catalog_id, r.confidence desc, r.record_key`
  const rows = new Map<string, Measurement[][]>(ids.map((id) => [id, []]))
  for (const r of await readRecords(sql, records)) rows.get(r.record.object_id)?.push(...r.byRow)

  const distanceIn = (derived: DerivedValue[]) => derived.find((d) => d.quantity === 'distance') ?? null
  const unsettled: string[] = []
  for (const [id, byRow] of rows) {
    const derived = derivedValues(byRow)
    distances.set(id, distanceIn(derived))
    if (!distanceSettled(derived)) unsettled.push(id)
  }
  for (const [id, parallaxes] of await dr4Parallaxes(sql, unsettled)) {
    if (parallaxes.length > 0) distances.set(id, distanceIn(derivedValues(rows.get(id) ?? [], parallaxes)))
  }
  return distances
}

/**
 * Gaia DR4's parallaxes of each object, as GET /objects lists them: from the DR4 source each
 * of its first two Gaia DR3 sources probably is (GaiaLookup.dr4Of). Only the parallax's
 * columns are read.
 */
async function dr4Parallaxes(sql: Sql, ids: string[]): Promise<Map<string, Measurement[]>> {
  const found = new Map<string, Measurement[]>()
  if (ids.length === 0) return found
  const identifiers = await sql<{ object_id: string; identifier: string }[]>`
    select i.object_id, i.identifier, 0 as ours
    from object_identifiers i
    where i.object_id in ${sql(ids)} and i.namespace = 'gaia_dr3'
    union all
    select r.object_id, simbad_display_name(s.id), 1
    from object_catalog_records r
    -- The case keeps the cast away from other catalogs' keys ('host:...').
    join simbad.ident s on s.oidref = case when r.catalog_id = 'simbad' then r.record_key::bigint end
    where r.object_id in ${sql(ids)} and r.catalog_id = 'simbad' and s.namespace = 'gaia_dr3'
    order by ours`
  const sources = new Map<string, bigint[]>()
  for (const { object_id, identifier } of identifiers) {
    const sourceId = gaiaDesignationId(identifier)
    const list = sources.get(object_id) ?? []
    if (sourceId !== null && !list.includes(sourceId) && list.length < DR3_SOURCES_READ) list.push(sourceId)
    sources.set(object_id, list)
  }
  if (sources.size === 0) return found
  const release = (await catalogInfo(sql, [GAIA_DR4]))[0]?.release ?? null
  await Promise.all([...sources].map(async ([id, dr3]) => {
    const parallaxes = await Promise.all(dr3.map(async (sourceId) => {
      const match = await gaia().dr4Of(sourceId)
      const row = match === null ? null : await gaia().dr4Parallax(match.source)
      if (!match || !row) return []
      const source: Source = { catalog: GAIA_DR4, release, record: String(match.source) }
      return gaiaDr4Measurements(row, source).filter((m) => m.quantity === 'parallax')
    }))
    found.set(id, parallaxes.flat())
  }))
  return found
}
