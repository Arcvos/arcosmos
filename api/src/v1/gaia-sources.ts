// Reading Gaia DR3 sources from the tiles on R2 (../gaia/catalog.ts), for the request.
//
// The functions that resolve and load objects take only a database client, and are called
// from every object route. Rather than hand each of them the bucket too, the request's
// lookup is kept in an AsyncLocalStorage (index.ts sets it once per request) and read
// where a Gaia source is needed. A lookup remembers what it has read, so resolving an
// identifier and then loading its object reads the tile once.
import { AsyncLocalStorage } from 'node:async_hooks'
import { GaiaCatalog, type Row } from '../gaia/catalog.ts'
import { r2Store } from '../gaia/store.ts'
import { ApiError } from './envelope.ts'

/** The build of the Gaia DR3 subset the API reads (ingest/README.md, Gaia DR3 subset). */
export const GAIA_DR3_BUILD = 'v2'
const PREFIX = `catalogs/gaia/dr3/${GAIA_DR3_BUILD}`

export interface GaiaLookup {
  /** The source's row, or null when Gaia DR3 has no such source, or no build can be read. */
  dr3(sourceId: bigint): Promise<Row | null>
}

const NONE: GaiaLookup = { dr3: async () => null }
const request = new AsyncLocalStorage<GaiaLookup>()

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

/** A lookup for one request. Without a bucket, as in tests that bind none, nothing is found. */
export function gaiaLookup(bucket: R2Bucket | undefined): GaiaLookup {
  if (!bucket) return NONE
  const read = new Map<bigint, Promise<Row | null>>()
  return {
    dr3(sourceId) {
      let row = read.get(sourceId)
      if (!row) {
        row = build(bucket).then(async (catalog) => {
          if (!catalog) return null
          try {
            return (await catalog.bySourceId(sourceId)).row
          } catch (error) {
            // The tile couldn't be read. Saying "no such object" would be a guess.
            console.error(error)
            throw new ApiError(503, 'unavailable', 'The Gaia catalog cannot be read right now. Try again shortly.')
          }
        })
        read.set(sourceId, row)
      }
      return row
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
