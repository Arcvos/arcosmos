// The Gaia tiles the tests read: a tiny build of real Gaia DR3 rows (fixtures/gaia-build.ts)
// behind the two interfaces the API reads tiles through, so no test needs R2.
import type { BlobStore } from '../src/gaia/store.ts'
import { GAIA_DR3_BUILD, GAIA_PREFIXES } from '../src/v1/gaia-sources.ts'
import { GAIA_FIXTURE_FILES } from './fixtures/gaia-build.ts'
import { GAIA_DR4_FIXTURE_FILES } from './fixtures/gaia-dr4-build.ts'

export { DR4_ONLY, PROXIMA_DR4, RENUMBERED_DR3, RENUMBERED_DR4, UNNAMED_DR4 } from './fixtures/gaia-dr4-build.ts'

/** A star within 100 pc that no stored object stands for: a GCNS row, and in the fixture. */
export const UNNAMED_SOURCE = 5255978086921291648n
/** Proxima Centauri's source, in the fixture too, which a stored object does stand for. */
export const PROXIMA_SOURCE = 5853498713190525696n

const files = new Map(Object.entries(GAIA_FIXTURE_FILES).map(([key, base64]) =>
  [key, Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]))

/** The prefix fixtureStore holds the build under. */
export const FIXTURE_PREFIX = 'fixture'

/** The fixture build as the reader's store, under FIXTURE_PREFIX, with every read it served. */
export function fixtureStore(): BlobStore & { reads: { key: string; bytes: number }[] } {
  const reads: { key: string; bytes: number }[] = []
  const fileAt = (key: string) => files.get(key.slice(FIXTURE_PREFIX.length + 1))
  return {
    reads,
    async getText(key) {
      const file = fileAt(key)
      return file ? new TextDecoder().decode(file) : null
    },
    async getRange(key, offset, length) {
      const file = fileAt(key)
      if (!file) throw new Error(`no fixture file ${key}`)
      reads.push({ key, bytes: length })
      return file.slice(offset, offset + length).buffer
    },
  }
}

const dr4Files = new Map(Object.entries(GAIA_DR4_FIXTURE_FILES).map(([key, base64]) =>
  [key, Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]))

/**
 * The fixture as the bucket the Worker binds, holding the DR3 build the API reads, and with
 * `dr4`, the DR4 builds too (core, companion and links). Without DR4, the API behaves as it
 * does where no DR4 build is published: DR3 sources stand as DR3 objects.
 */
export function fixtureBucket(options: { dr4?: boolean } = {}): R2Bucket {
  const builds: [string, (path: string) => Uint8Array | undefined][] = [
    [`catalogs/gaia/dr3/${GAIA_DR3_BUILD}/`, (path) => files.get(path)],
    ...(options.dr4 ? [
      [`${GAIA_PREFIXES.dr4}/`, (path: string) => dr4Files.get(`dr4/${path}`)],
      [`${GAIA_PREFIXES.dr4Companion}/`, (path: string) => dr4Files.get(`dr4-ap/${path}`)],
      [`${GAIA_PREFIXES.dr4Links}/`, (path: string) => dr4Files.get(`dr4-links/${path}`)],
    ] as [string, (path: string) => Uint8Array | undefined][] : []),
  ]
  const bucket = {
    async get(key: string, options?: { range?: { offset: number; length: number } }) {
      const build = builds.find(([prefix]) => key.startsWith(prefix))
      const file = build ? build[1](key.slice(build[0].length)) : undefined
      if (!file) return null
      const { offset = 0, length = file.length } = options?.range ?? {}
      const body = file.slice(offset, offset + length)
      return { text: async () => new TextDecoder().decode(body), arrayBuffer: async () => body.buffer }
    },
  }
  return bucket as unknown as R2Bucket
}
