// Reading Gaia DR3 sources from the tiles on R2 (../gaia/catalog.ts), for the request.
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
import { GaiaCatalog, type Row, type SourceLocation } from '../gaia/catalog.ts'
import { r2Store } from '../gaia/store.ts'
import { ApiError } from './envelope.ts'

/** The build of the Gaia DR3 subset the API reads (ingest/README.md, Gaia DR3 subset). */
export const GAIA_DR3_BUILD = 'v2'
const PREFIX = `catalogs/gaia/dr3/${GAIA_DR3_BUILD}`

export interface GaiaLookup {
  /** The source's row, or null when Gaia DR3 has no such source, or no build can be read. */
  dr3(sourceId: bigint): Promise<Row | null>
  /** Whether Gaia DR3 has the source, without reading its row unless it was read already. */
  exists(sourceId: bigint): Promise<boolean>
}

const NONE: GaiaLookup = { dr3: async () => null, exists: async () => false }
const request = new AsyncLocalStorage<GaiaLookup>()

/** How many sources' locations and rows an isolate keeps, the least recently used going first. */
export const LOCATIONS_KEPT = 4096
export const ROWS_KEPT = 512

/** What an isolate has read from one bucket's build, by source id. */
interface Kept {
  locations: Map<bigint, Promise<SourceLocation | null>>
  rows: Map<bigint, Promise<Row | null>>
}

const kept = new WeakMap<object, Kept>()

function keptFor(bucket: R2Bucket): Kept {
  let found = kept.get(bucket)
  if (!found) kept.set(bucket, found = { locations: new Map(), rows: new Map() })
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

/** A read of the tiles. One that fails is a 503: saying "no such object" would be a guess. */
async function tiles<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    console.error(error)
    throw new ApiError(503, 'unavailable', 'The Gaia catalog cannot be read right now. Try again shortly.')
  }
}

/** The build, opened once per isolate and bucket: two small files, then footers as tiles are read. */
const builds = new WeakMap<object, Promise<GaiaCatalog | null>>()

function build(bucket: R2Bucket): Promise<GaiaCatalog | null> {
  let opened = builds.get(bucket)
  if (!opened) {
    opened = GaiaCatalog.open(r2Store(bucket), PREFIX).catch((error: unknown) => {
      // No build in this bucket, as in local development with an empty simulated bucket.
      // Not kept, so a build published later is found.
      console.warn(`Gaia DR3 tiles can't be read (${String(error)}); Gaia-only sources won't resolve.`)
      builds.delete(bucket)
      return null
    })
    builds.set(bucket, opened)
  }
  return opened
}

/**
 * A lookup for one request, sharing what the isolate has read from the bucket. Without a
 * bucket, as in tests that bind none, nothing is found. Without a build in it, nothing is
 * found and nothing is kept, so a build published later is found.
 */
export function gaiaLookup(bucket: R2Bucket | undefined): GaiaLookup {
  if (!bucket) return NONE
  const { locations, rows } = keptFor(bucket)
  const locate = (catalog: GaiaCatalog, sourceId: bigint) =>
    remember(locations, sourceId, LOCATIONS_KEPT, () => tiles(() => catalog.locate(sourceId)))
  return {
    async dr3(sourceId) {
      const catalog = await build(bucket)
      if (!catalog) return null
      return remember(rows, sourceId, ROWS_KEPT, async () => {
        const location = await locate(catalog, sourceId)
        return location ? tiles(() => catalog.rowAt(location)) : null
      })
    },
    async exists(sourceId) {
      const catalog = await build(bucket)
      if (!catalog) return false
      const row = rows.get(sourceId)
      if (row) return (await row) !== null
      return (await locate(catalog, sourceId)) !== null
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
