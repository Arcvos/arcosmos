// The distance from the Sun of many stored objects at once, for lists that place stars by it.
//
// hostDistances gives the NASA Exoplanet Archive's hosts theirs, all of them in one go, for
// GET /exoplanets to filter and sort by: from PostgreSQL alone, with Gaia DR4's parallaxes from
// the copy ingestion keeps for them (planet_host_dr4).
//
// distancesOf gives each object's exactly as GET /objects does in `derived` (derivedValues,
// distanceFromSun in derived.ts), for GET /stars/bright. Their catalog records are read one
// query per table (readRecords), and Gaia DR4's parallaxes only for the objects whose distance
// they could change (distanceSettled), a few columns each.
import type { Sql } from '../db.ts'
import type { Row } from '../gaia/catalog.ts'
import { derivedValues, distanceFromSun, distanceSettled } from './derived.ts'
import {
  GAIA_DR4, SAME_SOURCE_DR3_COLUMNS, gaiaDesignationId, gaiaDr4Measurements, sameSourceByPosition,
} from './gaia-objects.ts'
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
  const rows = await recordsOf(sql, ids)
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

const distanceIn = (derived: DerivedValue[]) => derived.find((d) => d.quantity === 'distance') ?? null

/** The measurements of each object's catalog records, a list per row, as GET /objects reads them. */
async function recordsOf(sql: Sql, ids: string[]): Promise<Map<string, Measurement[][]>> {
  const records = await sql<{ object_id: string; catalog_id: string; record_key: string; release: string | null }[]>`
    select r.object_id, r.catalog_id, r.record_key, a.release_identifier as release
    from object_catalog_records r
    left join catalog_releases a on a.catalog_id = r.catalog_id and a.status = 'active'
    where r.object_id in ${sql(ids)}
    order by r.catalog_id, r.confidence desc, r.record_key`
  const rows = new Map<string, Measurement[][]>(ids.map((id) => [id, []]))
  for (const r of await readRecords(sql, records)) rows.get(r.record.object_id)?.push(...r.byRow)
  return rows
}

/** Each object's Gaia DR3 sources, the first two, as GET /objects takes them. */
async function dr3SourcesOf(sql: Sql, ids: string[]): Promise<Map<string, bigint[]>> {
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
  return sources
}

/** A DR4 source's parallax as a measurement, from its columns. */
function parallaxOf(row: Row, dr4: bigint | string, release: string | null): Measurement[] {
  const source: Source = { catalog: GAIA_DR4, release, record: String(dr4) }
  return gaiaDr4Measurements(row, source).filter((m) => m.quantity === 'parallax')
}

/**
 * Gaia DR4's parallaxes of each object, as GET /objects lists them: from the DR4 source each
 * of its first two Gaia DR3 sources probably is (GaiaLookup.dr4Of). Only the parallax's
 * columns are read.
 */
async function dr4Parallaxes(sql: Sql, ids: string[]): Promise<Map<string, Measurement[]>> {
  const found = new Map<string, Measurement[]>()
  if (ids.length === 0) return found
  const sources = await dr3SourcesOf(sql, ids)
  if (sources.size === 0) return found
  const release = (await catalogInfo(sql, [GAIA_DR4]))[0]?.release ?? null
  await Promise.all([...sources].map(async ([id, dr3]) => {
    const parallaxes = await Promise.all(dr3.map(async (sourceId) => {
      const match = await gaia().dr4Of(sourceId)
      const row = match === null ? null : await gaia().dr4Parallax(match.source)
      return match && row ? parallaxOf(row, match.source, release) : []
    }))
    found.set(id, parallaxes.flat())
  }))
  return found
}

/** A planet host's Gaia DR4 source, as ingestion copied it (db/migrations/0033). Ids are text. */
type HostDr4Row = Row & { dr3_source_id: string; dr4_source_id: string; found_by: 'dr3_neighbourhood' | 'same_source_id' }

/**
 * The same parallaxes for planet hosts, from ingestion's copy in PostgreSQL instead of the
 * tiles. A source found by its number alone counts only where it is the DR3 source by position,
 * as dr4Of has it. A host ingestion hasn't read yet has none.
 */
async function hostDr4Parallaxes(sql: Sql, ids: string[]): Promise<Map<string, Measurement[]>> {
  const found = new Map<string, Measurement[]>()
  if (ids.length === 0) return found
  const sources = await dr3SourcesOf(sql, ids)
  const wanted = [...new Set([...sources.values()].flat())].map(String)
  if (wanted.length === 0) return found
  const [rows, info] = await Promise.all([
    sql<HostDr4Row[]>`
      select * from planet_host_dr4 where dr3_source_id in ${sql(wanted)} and dr4_source_id is not null`,
    catalogInfo(sql, [GAIA_DR4]),
  ])
  const release = info[0]?.release ?? null
  const byDr3 = new Map(rows.filter((row) => row.found_by === 'dr3_neighbourhood'
    || sameSourceByPosition(row, Object.fromEntries(SAME_SOURCE_DR3_COLUMNS.map((c) => [c, row[`dr3_${c}`]]))))
    .map((row) => [BigInt(row.dr3_source_id), row]))
  for (const [id, dr3] of sources) {
    found.set(id, dr3.flatMap((sourceId) => {
      const row = byDr3.get(sourceId)
      return row ? parallaxOf(row, row.dr4_source_id, release) : []
    }))
  }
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
 * It is the distance GET /objects gives the host. Where SIMBAD or the literature compilation
 * settles it (distanceSettled), as for nine hosts in ten, only the parallaxes and distances are
 * read: the radius plays no part, since an angular diameter's is computed at the same distance
 * (radiusDistance). For the others Gaia DR4's parallax may change it, and GET /objects reads
 * that from the tiles on R2, which thousands of hosts in one request can't: here it comes from
 * ingestion's copy, and the host's records are read whole, since a radius then does count.
 */
export async function hostDistances(sql: Sql, hostnames?: string[]): Promise<Map<string, DerivedValue | null>> {
  const distances = new Map<string, DerivedValue | null>()
  if (hostnames?.length === 0) return distances
  const keys = hostnames && [...new Set(hostnames)].map((name) => `host:${name}`)
  const records = await sql<{ host: string; object_id: string; catalog_id: string; record_key: string; release: string | null }[]>`
    select substr(h.record_key, 6) as host, h.object_id, r.catalog_id, r.record_key, a.release_identifier as release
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
  const objects = new Map(records.map((r) => [r.host, r.object_id]))
  const unsettled = new Map<string, string>()
  for (const [host, list] of measurements) {
    const distance = distanceFromSun(list, null)
    distances.set(host, distance)
    if (!distanceSettled(distance ? [distance] : [])) unsettled.set(host, objects.get(host)!)
  }
  const parallaxes = await hostDr4Parallaxes(sql, [...new Set(unsettled.values())])
  const changed = [...parallaxes].filter(([, list]) => list.length > 0).map(([id]) => id)
  if (changed.length === 0) return distances
  const rows = await recordsOf(sql, changed)
  for (const [host, id] of unsettled) {
    const byRow = rows.get(id)
    if (byRow) distances.set(host, distanceIn(derivedValues(byRow, parallaxes.get(id))))
  }
  return distances
}
