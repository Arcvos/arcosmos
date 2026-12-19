// Reading Gaia sources from the tiles on R2 (../gaia/catalog.ts), for the request: DR3's,
// and DR4's with their companion of astrophysical parameters and the links from DR3 to DR4
// (GAIA_DR4.md at the repo root).
//
// The functions that resolve and load objects take only a database client, and are called
// from every object route. Rather than hand each of them the bucket too, the request's
// lookup is kept in an AsyncLocalStorage (index.ts sets it once per request) and read
// where a Gaia source is needed.
//
// What has been read is kept for the isolate's life, since a build never changes: where a
// source is, and its row. The lookup page asks for a Gaia-only object, then its parents,
// members and classifications by id, four requests that each used to read the source's
// row group (3 MB, 150 to 290 ms of CPU). Now only the first does. The others need only
// to know the source exists, which its location says, and in another isolate costs only
// the ids (0.12 MB).
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  ConeCursorError, GaiaCatalog, NoGaiaBuildError, type ConeScanQuery, type ConeScanResult, type Row, type SourceLocation,
} from '../gaia/catalog.ts'
import { r2Store } from '../gaia/store.ts'
import { ApiError } from './envelope.ts'
import {
  DR3_NEIGHBOURHOOD, type GaiaMatch, SAME_SOURCE_DR3_COLUMNS, SAME_SOURCE_DR4_COLUMNS, SAME_SOURCE_ID_AND_POSITION,
  sameSourceByPosition,
} from './gaia-objects.ts'

/** The build of the Gaia DR3 subset the API reads (ingest/README.md, Gaia DR3 subset). */
export const GAIA_DR3_BUILD = 'v2'
/** The builds of Gaia DR4 the API reads: core and companion share a name (GAIA_DR4.md). */
export const GAIA_DR4_BUILD = 'v1'
/** The build of the links from renumbered Gaia DR3 sources to DR4 (`gaia-dr4-links`). */
export const GAIA_DR4_LINKS_BUILD = 'v1'
export const GAIA_PREFIXES = {
  dr3: `catalogs/gaia/dr3/${GAIA_DR3_BUILD}`,
  dr4: `catalogs/gaia/dr4/${GAIA_DR4_BUILD}`,
  dr4Companion: `catalogs/gaia/dr4-ap/${GAIA_DR4_BUILD}`,
  dr4Links: `catalogs/gaia/dr4-links/${GAIA_DR4_LINKS_BUILD}`,
} as const

/**
 * The companion's columns that classify a DR4 source (gaiaDr4Type): DSC-Combmod's three
 * probabilities and ESA's two candidate tables. They sit side by side in its files.
 */
export const DR4_CLASS_COLUMNS = [
  'classprob_dsc_combmod_star', 'classprob_dsc_combmod_quasar', 'classprob_dsc_combmod_galaxy',
  'in_qso_candidates', 'in_galaxy_candidates',
]

/**
 * The core's columns a DR4 parallax is read from (gaiaDr4Measurements): the value, its error,
 * the solution it came from and ESA's flag on the astrometry. They sit side by side in its files.
 */
export const DR4_PARALLAX_COLUMNS = ['parallax', 'parallax_error', 'astrometry_origin', 'unreliable_astrometry']

/** A Gaia DR4 source that exists, and the DR3 source it probably is (dr3_source_id), if any. */
export interface Dr4Link {
  dr3: bigint | null
}

/** What can be read of the builds. One that is there but can't be read throws a 503. */
export interface GaiaLookup {
  /** The source's row, or null when Gaia DR3 has no such source, or there is no build. */
  dr3(sourceId: bigint): Promise<Row | null>
  /** Whether Gaia DR3 has the source, without reading its row unless it was read already. */
  exists(sourceId: bigint): Promise<boolean>
  /**
   * The DR4 source's row: its core columns and its companion's, or null when Gaia DR4 has
   * no such source, or there is no build. Without a companion build, the core alone.
   */
  dr4(sourceId: bigint): Promise<Row | null>
  /** Whether Gaia DR4 has the source, and its DR3 counterpart, from its ids' row group alone. */
  dr4Link(sourceId: bigint): Promise<Dr4Link | null>
  /**
   * The source's DR4_CLASS_COLUMNS, from its row when that was read, else from the
   * companion's chunks of those columns alone (about 0.25 MB). Null when Gaia DR4 has no
   * such source; all null without a companion build.
   */
  dr4Class(sourceId: bigint): Promise<Row | null>
  /**
   * The source's DR4_PARALLAX_COLUMNS, from its row when that was read, else from the core's
   * chunks of those columns alone (about 0.1 MB). Null when Gaia DR4 has no such source.
   */
  dr4Parallax(sourceId: bigint): Promise<Row | null>
  /**
   * The Gaia DR4 source a DR3 source probably is: the same number when that DR4 source's
   * dr3_source_id names it (97% of them), else the links build's, confirmed the same way,
   * else the same number when DR4 gives that source no DR3 counterpart and it is this one by
   * position (sameNumberDr3). Null when there is none, or no build.
   */
  dr4Of(dr3SourceId: bigint): Promise<GaiaMatch | null>
  /**
   * The Gaia DR3 source a DR4 source probably is: its dr3_source_id (ESA's cross-match),
   * else the DR3 source of its number where sameNumberDr3 finds it. Null when there is none,
   * Gaia DR4 has no such source, or there is no build.
   */
  dr3Of(dr4SourceId: bigint): Promise<GaiaMatch | null>
  /**
   * The DR3 source of a DR4 source's own number, when ESA's cross-match gives the DR4 source
   * no DR3 counterpart (dr3_source_id is null), Gaia DR3 has a source of that number, ESA's
   * links give that DR3 source to no other DR4 source, and the two are one source by position
   * and brightness (sameSourceByPosition). Reads the DR3 source's location with its position
   * (about 0.3 MB), the links, and the DR4 source's position unless its row was read. Null
   * otherwise, or when there is no build.
   */
  sameNumberDr3(dr4SourceId: bigint): Promise<bigint | null>
  /**
   * A page of a cone over Gaia DR3 (GaiaCatalog.coneScan), or null when there is no build.
   * A cursor naming a tile the cone doesn't cover throws ConeCursorError.
   */
  dr3Cone(query: ConeScanQuery): Promise<ConeScanResult | null>
}

const NONE: GaiaLookup = {
  dr3: async () => null, exists: async () => false,
  dr4: async () => null, dr4Link: async () => null, dr4Class: async () => null, dr4Parallax: async () => null,
  dr4Of: async () => null,
  dr3Of: async () => null, sameNumberDr3: async () => null, dr3Cone: async () => null,
}
const request = new AsyncLocalStorage<GaiaLookup>()

/** How many sources' locations and rows an isolate keeps, the least recently used going first. */
export const LOCATIONS_KEPT = 4096
export const ROWS_KEPT = 512

type Located = SourceLocation & { values?: Row }

/** What an isolate has read from one bucket's builds, by source id, each release apart. */
interface Kept {
  locations: Map<bigint, Promise<SourceLocation | null>>
  rows: Map<bigint, Promise<Row | null>>
  dr4Locations: Map<bigint, Promise<Located | null>>
  dr4Rows: Map<bigint, Promise<Row | null>>
  dr4Classes: Map<bigint, Promise<Row | null>>
  dr4Parallaxes: Map<bigint, Promise<Row | null>>
  dr4Of: Map<bigint, Promise<GaiaMatch | null>>
  sameNumber: Map<bigint, Promise<bigint | null>>
}

const kept = new WeakMap<object, Kept>()

function keptFor(bucket: R2Bucket): Kept {
  let found = kept.get(bucket)
  if (!found) {
    kept.set(bucket, found = {
      locations: new Map(), rows: new Map(),
      dr4Locations: new Map(), dr4Rows: new Map(), dr4Classes: new Map(), dr4Parallaxes: new Map(), dr4Of: new Map(),
      sameNumber: new Map(),
    })
  }
  return found
}

/**
 * The answer `map` holds for `key`, or `read`'s, kept. Concurrent requests for one key
 * share one read. A read that fails isn't kept, so the next request tries again.
 */
export function remember<T>(map: Map<bigint, Promise<T>>, key: bigint, limit: number, read: () => Promise<T>): Promise<T> {
  let answer = map.get(key)
  if (answer) {
    map.delete(key)  // most recently used goes last
  } else {
    answer = read()
    answer.catch(() => { if (map.get(key) === answer) map.delete(key) })
    if (map.size >= limit) map.delete(map.keys().next().value!)
  }
  map.set(key, answer)
  return answer
}

/** A failed read of the tiles, as a 503: saying "no such object" would be a guess. */
function unreadable(error: unknown): ApiError {
  console.error(error)
  return new ApiError(503, 'unavailable', 'The Gaia catalog cannot be read right now. Try again shortly.')
}

/** A read of the tiles. One that fails is a 503. */
async function tiles<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    throw unreadable(error)
  }
}

/** Each build, opened once per isolate and bucket: two small files, then footers as tiles are read. */
const builds = new WeakMap<object, Map<string, Promise<GaiaCatalog | null>>>()

/**
 * The build at `prefix`, or null when the bucket has none. One that's there but can't be
 * read is a 503, not null: what was concluded without it (no DR4 counterpart, no
 * astrophysical parameters) would be wrong, and kept.
 */
function build(bucket: R2Bucket, prefix: string): Promise<GaiaCatalog | null> {
  let byPrefix = builds.get(bucket)
  if (!byPrefix) builds.set(bucket, byPrefix = new Map())
  let opened = byPrefix.get(prefix)
  if (!opened) {
    opened = GaiaCatalog.open(r2Store(bucket), prefix).catch((error: unknown) => {
      // Neither is kept, so a build published later is found, and a failed read tried again.
      byPrefix.delete(prefix)
      if (!(error instanceof NoGaiaBuildError)) throw unreadable(error)
      // No build in this bucket, as in local development with an empty simulated bucket.
      console.warn(`${error.message}; its sources won't resolve.`)
      return null
    })
    byPrefix.set(prefix, opened)
  }
  return opened
}

const sourceIdOf = (value: unknown): bigint | null =>
  typeof value === 'string' && /^\d{1,19}$/.test(value) ? BigInt(value) : null

/**
 * A lookup for one request, sharing what the isolate has read from the bucket. Without a
 * bucket, as in tests that bind none, nothing is found. Without a build in it, nothing is
 * found and nothing is kept, so a build published later is found (but an answer reached
 * without the links, with a DR4 build there, is kept). A build that can't be read is a 503,
 * and nothing is kept of that either.
 *
 * `admit` runs before every read of the tiles, and may throw to refuse it: the request's
 * limit on Gaia reads (gaiaAdmission in rate-limit.ts). What the isolate has kept is
 * answered without it. Concurrent requests for one source share its read, so a refused
 * read can fail them too: rare, and they can try again.
 */
export function gaiaLookup(bucket: R2Bucket | undefined, admit: () => Promise<void> = async () => {}): GaiaLookup {
  if (!bucket) return NONE
  const { locations, rows, dr4Locations, dr4Rows, dr4Classes, dr4Parallaxes, dr4Of, sameNumber } = keptFor(bucket)
  const readTiles = async <T>(fn: () => Promise<T>): Promise<T> => {
    await admit()
    return tiles(fn)
  }
  const locate = (catalog: GaiaCatalog, sourceId: bigint) =>
    remember(locations, sourceId, LOCATIONS_KEPT, () => readTiles(() => catalog.locate(sourceId)))
  // A DR4 source's location comes with its dr3_source_id, read with the ids.
  const locateDr4 = (catalog: GaiaCatalog, sourceId: bigint) =>
    remember(dr4Locations, sourceId, LOCATIONS_KEPT, () => readTiles(() => catalog.locateWith(sourceId, ['dr3_source_id'])))
  const link = async (sourceId: bigint): Promise<Dr4Link | null> => {
    const catalog = await build(bucket, GAIA_PREFIXES.dr4)
    if (!catalog) return null
    const location = await locateDr4(catalog, sourceId)
    return location ? { dr3: sourceIdOf(location.values?.dr3_source_id) } : null
  }
  // The renumbered DR4 source ESA's links give a DR3 source, if any, read once per lookup:
  // dr4Of and sameNumberDr3 both ask for an unlinked source's.
  const renumberedReads = new Map<bigint, Promise<bigint | null>>()
  const renumberedFrom = (dr3SourceId: bigint): Promise<bigint | null> => {
    let read = renumberedReads.get(dr3SourceId)
    if (!read) {
      renumberedReads.set(dr3SourceId, read = (async () => {
        const links = await build(bucket, GAIA_PREFIXES.dr4Links)
        if (!links) return null
        const row = await readTiles(() => links.findSorted(dr3SourceId, Number(dr3SourceId >> 35n), 'dr3_source_id', ['source_id']))
        return sourceIdOf(row?.source_id)
      })())
      read.catch(() => renumberedReads.delete(dr3SourceId))
    }
    return read
  }
  const sameNumberDr3 = async (sourceId: bigint): Promise<bigint | null> => {
    const [dr4, dr3] = await Promise.all([build(bucket, GAIA_PREFIXES.dr4), build(bucket, GAIA_PREFIXES.dr3)])
    if (!dr4 || !dr3) return null
    return remember(sameNumber, sourceId, LOCATIONS_KEPT, async () => {
      const location = await locateDr4(dr4, sourceId)
      if (!location || sourceIdOf(location.values?.dr3_source_id) !== null) return null
      const [old, renumbered] = await Promise.all([
        readTiles(() => dr3.locateWith(sourceId, SAME_SOURCE_DR3_COLUMNS)),
        renumberedFrom(sourceId),
      ])
      if (!old || renumbered !== null) return null
      const read = dr4Rows.get(sourceId)
      const place = (read && await read)
        ?? await readTiles(() => dr4.columnsAt(
          { path: location.path, group: location.group, index: location.index }, SAME_SOURCE_DR4_COLUMNS))
      return sameSourceByPosition(place, old.values) ? sourceId : null
    })
  }
  return {
    async dr3(sourceId) {
      const catalog = await build(bucket, GAIA_PREFIXES.dr3)
      if (!catalog) return null
      return remember(rows, sourceId, ROWS_KEPT, async () => {
        const location = await locate(catalog, sourceId)
        return location ? readTiles(() => catalog.rowAt(location)) : null
      })
    },
    async exists(sourceId) {
      const catalog = await build(bucket, GAIA_PREFIXES.dr3)
      if (!catalog) return false
      const row = rows.get(sourceId)
      if (row) return (await row) !== null
      return (await locate(catalog, sourceId)) !== null
    },
    async dr4(sourceId) {
      const catalog = await build(bucket, GAIA_PREFIXES.dr4)
      if (!catalog) return null
      const companion = await build(bucket, GAIA_PREFIXES.dr4Companion)
      const read = async () => {
        const location = await locateDr4(catalog, sourceId)
        if (!location) return null
        const where: SourceLocation = { path: location.path, group: location.group, index: location.index }
        // The companion holds the same rows in the same order and row groups.
        const [core, parameters] = await Promise.all([
          readTiles(() => catalog.rowAt(where)),
          companion ? readTiles(() => companion.rowAt(where)) : Promise.resolve(null),
        ])
        if (parameters && parameters.source_id !== core.source_id) {
          console.error(`Gaia DR4 companion row ${JSON.stringify(where)} is ${parameters.source_id}, not ${core.source_id}`)
          return core
        }
        return { ...parameters, ...core }
      }
      // The core alone isn't kept, so a companion published later is found.
      return companion ? remember(dr4Rows, sourceId, ROWS_KEPT, read) : read()
    },
    dr4Link: link,
    async dr4Class(sourceId) {
      const read = dr4Rows.get(sourceId)
      if (read) {
        const row = await read
        return row && Object.fromEntries(DR4_CLASS_COLUMNS.map((c) => [c, row[c] ?? null]))
      }
      const catalog = await build(bucket, GAIA_PREFIXES.dr4)
      if (!catalog) return null
      const companion = await build(bucket, GAIA_PREFIXES.dr4Companion)
      if (!companion) {
        return await locateDr4(catalog, sourceId) && Object.fromEntries(DR4_CLASS_COLUMNS.map((c) => [c, null]))
      }
      return remember(dr4Classes, sourceId, LOCATIONS_KEPT, async () => {
        const location = await locateDr4(catalog, sourceId)
        if (!location) return null
        const where: SourceLocation = { path: location.path, group: location.group, index: location.index }
        return readTiles(() => companion.columnsAt(where, DR4_CLASS_COLUMNS))
      })
    },
    async dr4Parallax(sourceId) {
      const read = dr4Rows.get(sourceId)
      if (read) {
        const row = await read
        return row && Object.fromEntries(DR4_PARALLAX_COLUMNS.map((c) => [c, row[c] ?? null]))
      }
      const catalog = await build(bucket, GAIA_PREFIXES.dr4)
      if (!catalog) return null
      return remember(dr4Parallaxes, sourceId, LOCATIONS_KEPT, async () => {
        const location = await locateDr4(catalog, sourceId)
        if (!location) return null
        const where: SourceLocation = { path: location.path, group: location.group, index: location.index }
        return readTiles(() => catalog.columnsAt(where, DR4_PARALLAX_COLUMNS))
      })
    },
    async dr4Of(dr3SourceId) {
      if (!await build(bucket, GAIA_PREFIXES.dr4)) return null
      return remember(dr4Of, dr3SourceId, LOCATIONS_KEPT, async (): Promise<GaiaMatch | null> => {
        // The same number, when DR4 says that source is this one.
        const same = await link(dr3SourceId)
        if (same?.dr3 === dr3SourceId) return { source: dr3SourceId, by: DR3_NEIGHBOURHOOD }
        // Else the renumbered source the links name, confirmed by its own dr3_source_id.
        const renumbered = await renumberedFrom(dr3SourceId)
        if (renumbered !== null) {
          return (await link(renumbered))?.dr3 === dr3SourceId ? { source: renumbered, by: DR3_NEIGHBOURHOOD } : null
        }
        // Else the same number with no counterpart of its own, when it is this source by position.
        if (same && same.dr3 === null && await sameNumberDr3(dr3SourceId) === dr3SourceId) {
          return { source: dr3SourceId, by: SAME_SOURCE_ID_AND_POSITION }
        }
        return null
      })
    },
    async dr3Of(dr4SourceId) {
      const own = await link(dr4SourceId)
      if (!own) return null
      if (own.dr3 !== null) return { source: own.dr3, by: DR3_NEIGHBOURHOOD }
      const same = await sameNumberDr3(dr4SourceId)
      return same === null ? null : { source: same, by: SAME_SOURCE_ID_AND_POSITION }
    },
    sameNumberDr3,
    async dr3Cone(query) {
      const catalog = await build(bucket, GAIA_PREFIXES.dr3)
      if (!catalog) return null
      await admit()
      try {
        return await catalog.coneScan(query)
      } catch (error) {
        throw error instanceof ConeCursorError ? error : unreadable(error)
      }
    },
  }
}

/** Runs `fn` with `lookup` as the request's. */
export function withGaia<T>(lookup: GaiaLookup, fn: () => T): T {
  return request.run(lookup, fn)
}

/** The request's lookup. Outside a request, nothing is found. */
export function gaia(): GaiaLookup {
  return request.getStore() ?? NONE
}
