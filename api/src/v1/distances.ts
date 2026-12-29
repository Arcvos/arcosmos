// The distance from the Sun of many stored objects at once, for lists that place stars by it.
//
// hostDistances gives the NASA Exoplanet Archive's hosts theirs, all of them in one go, for
// GET /exoplanets to filter and sort by: from PostgreSQL alone, so without Gaia DR4's
// parallaxes.
//
// distancesOf gives each object's exactly as GET /objects does in `derived` (derivedValues,
// distanceFromSun in derived.ts), for GET /stars/bright. Their catalog records are read one
// query per table (readRecords), and Gaia DR4's parallaxes only for the objects whose distance
// they could change (distanceSettled), a few columns each.
import type { Sql } from '../db.ts'
import { derivedValues, distanceFromSun, distanceSettled } from './derived.ts'
import { GAIA_DR4, gaiaDesignationId, gaiaDr4Measurements } from './gaia-objects.ts'
import { gaia } from './gaia-sources.ts'
import { measurementsFrom, readRecordsOf, recordLabel, recordTable, type RecordTable } from './measurements.ts'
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

const ARCHIVE_ID = 'nasa-exoplanet-archive'

/** The part of each record table a distance can come from, or null where there is none. */
const distanceTables = new Map<RecordTable, RecordTable | null>()

/** `spec` with only its parallax and distance (or the quantities its rows name), and no companions. */
function distanceTable(spec: RecordTable): RecordTable | null {
  let narrow = distanceTables.get(spec)
  if (narrow === undefined) {
    const quantities = spec.quantities.filter((q) =>
      typeof q.quantity === 'object' || q.quantity === 'parallax' || q.quantity === 'distance')
    narrow = quantities.length > 0 ? { ...spec, quantities, companions: undefined, extra: undefined } : null
    distanceTables.set(spec, narrow)
  }
  return narrow
}

/**
 * The distance from the Sun of the archive's hosts, by the archive's name for each
 * (`hostname`), null where none is known: every host's, or those of `hostnames`. A host with no
 * object yet (identity sync hasn't linked it) isn't in the map.
 *
 * It is distanceFromSun's rule on every catalog in PostgreSQL. That is the distance GET /objects
 * gives the host whenever distanceSettled holds, so for every host whose `inputs` name SIMBAD
 * or the literature compilation. For the others GET /objects also reads Gaia DR4's parallaxes, from the
 * tiles on R2, which thousands of hosts in one request can't. On 2026-12-29 that changed the
 * distance of 56 of 4,857 hosts, the nearest at 115 pc; the rest agreed.
 *
 * The radius plays no part: an angular diameter's is computed at the same distance
 * (radiusDistance), so only the parallaxes and distances are read.
 */
export async function hostDistances(sql: Sql, hostnames?: string[]): Promise<Map<string, DerivedValue | null>> {
  const distances = new Map<string, DerivedValue | null>()
  if (hostnames?.length === 0) return distances
  const keys = hostnames && [...new Set(hostnames)].map((name) => `host:${name}`)
  const records = await sql<{ host: string; catalog_id: string; record_key: string; release: string | null }[]>`
    select substr(h.record_key, 6) as host, r.catalog_id, r.record_key, a.release_identifier as release
    from object_catalog_records h
    join object_catalog_records r on r.object_id = h.object_id
    left join catalog_releases a on a.catalog_id = r.catalog_id and a.status = 'active'
    where h.catalog_id = ${ARCHIVE_ID} and ${keys ? sql`h.record_key in ${sql(keys)}` : sql`h.record_key like 'host:%'`}
    order by r.catalog_id, r.confidence desc, r.record_key`

  const targets = records.map((r) => {
    const target = recordTable(r.catalog_id, r.record_key)
    const spec = target && distanceTable(target.spec)
    return spec ? { spec, key: target.key } : null
  })
  const wanted = new Map<RecordTable, string[]>()
  for (const t of targets) {
    if (!t) continue
    const list = wanted.get(t.spec)
    if (list) list.push(t.key)
    else wanted.set(t.spec, [t.key])
  }
  const read = new Map(await Promise.all([...wanted].map(async ([spec, list]) =>
    [spec, await readRecordsOf(sql, spec, list)] as const)))

  const measurements = new Map<string, Measurement[]>()
  records.forEach((r, i) => {
    let list = measurements.get(r.host)
    if (!list) measurements.set(r.host, list = [])
    const target = targets[i]
    if (!target) return
    const source: Source = { catalog: r.catalog_id, release: r.release, record: recordLabel(r.catalog_id, r.record_key) }
    for (const row of read.get(target.spec)?.get(target.key) ?? []) list.push(...measurementsFrom(target.spec, row, source))
  })
  for (const [host, list] of measurements) distances.set(host, distanceFromSun(list, null))
  return distances
}
