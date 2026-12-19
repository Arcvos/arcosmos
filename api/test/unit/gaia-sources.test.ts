// The request's Gaia lookup (src/v1/gaia-sources.ts): what it reads from the bucket, and
// what the isolate keeps of it between requests. Each test binds a bucket of its own, so
// nothing kept by one test reaches another.
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/v1/envelope.ts'
import { DR4_CLASS_COLUMNS, GAIA_PREFIXES, type GaiaLookup, gaiaLookup, remember } from '../../src/v1/gaia-sources.ts'
import { PROXIMA_DR4, PROXIMA_SOURCE, RENUMBERED_DR3, RENUMBERED_DR4, UNNAMED_SOURCE, fixtureBucket } from '../gaia-fixture.ts'

/** The fixture bucket, recording each ranged read, and failing the first `failures` of them. */
function countingBucket(failures = 0) {
  const inner = fixtureBucket()
  const reads: number[] = []
  const bucket = {
    async get(key: string, options?: { range?: { offset: number; length: number } }) {
      if (options?.range) {
        if (failures > 0) {
          failures -= 1
          throw new Error('R2 is unavailable')
        }
        reads.push(options.range.length)
      }
      return inner.get(key, options)
    },
  } as unknown as R2Bucket
  return { bucket, reads }
}

describe('the Gaia lookup', () => {
  it('learns a source exists from its ids alone, and knows one it lacks', async () => {
    const whole = countingBucket()
    await gaiaLookup(whole.bucket).dr3(PROXIMA_SOURCE)
    const groupBytes = whole.reads.at(-1)!

    const { bucket, reads } = countingBucket()
    // A source the build lacks, in the same pixel: it reads the tile's footer (cached from
    // then on) and the ids, and finds nothing.
    expect(await gaiaLookup(bucket).exists(PROXIMA_SOURCE + 1n)).toBe(false)
    reads.length = 0
    expect(await gaiaLookup(bucket).exists(PROXIMA_SOURCE)).toBe(true)
    expect(reads.length).toBeGreaterThan(0)
    for (const bytes of reads) expect(bytes).toBeLessThan(groupBytes / 4)
  })

  it('keeps what it read for the next request: the location, then the row', async () => {
    const { bucket, reads } = countingBucket()
    await gaiaLookup(bucket).exists(UNNAMED_SOURCE)
    const afterExists = reads.length

    // Another request reads the row: the location is known, so only its row group is read.
    const row = await gaiaLookup(bucket).dr3(UNNAMED_SOURCE)
    expect(row).toMatchObject({ source_id: String(UNNAMED_SOURCE) })
    expect(reads.length).toBe(afterExists + 1)

    // And the requests after that read nothing at all.
    expect(await gaiaLookup(bucket).dr3(UNNAMED_SOURCE)).toEqual(row)
    expect(await gaiaLookup(bucket).exists(UNNAMED_SOURCE)).toBe(true)
    expect(reads.length).toBe(afterExists + 1)
  })

  it('shares one read among requests asking at once', async () => {
    const { bucket, reads } = countingBucket()
    const [a, b] = await Promise.all([gaiaLookup(bucket).dr3(PROXIMA_SOURCE), gaiaLookup(bucket).dr3(PROXIMA_SOURCE)])
    expect(a).toEqual(b)
    const alone = countingBucket()
    await gaiaLookup(alone.bucket).dr3(PROXIMA_SOURCE)
    expect(reads.length).toBe(alone.reads.length)
  })

  it('answers a failed read with a 503, and keeps nothing of it', async () => {
    const { bucket } = countingBucket(1)
    await expect(gaiaLookup(bucket).dr3(PROXIMA_SOURCE)).rejects.toSatisfy(
      (e: unknown) => e instanceof ApiError && e.status === 503)
    expect(await gaiaLookup(bucket).dr3(PROXIMA_SOURCE)).toMatchObject({ source_id: String(PROXIMA_SOURCE) })
  })
})

/** The fixture bucket with DR4, whose build at `prefix` is missing or can't be read until `state` says it's there. */
function bucketWithout(prefix: string, how: 'missing' | 'failing') {
  const inner = fixtureBucket({ dr4: true })
  const state = { there: false }
  const bucket = {
    async get(key: string, options?: R2GetOptions) {
      if (!state.there && key.startsWith(`${prefix}/`)) {
        if (how === 'missing') return null
        throw new Error('R2 is unavailable')
      }
      return inner.get(key, options)
    },
  } as unknown as R2Bucket
  return { bucket, state }
}

describe('a Gaia build that can\'t be read', () => {
  const questions: [string, keyof typeof GAIA_PREFIXES, (g: GaiaLookup) => Promise<unknown>][] = [
    ['a DR3 source\'s row, without DR3', 'dr3', (g) => g.dr3(PROXIMA_SOURCE)],
    ['a DR3 source\'s DR4 one, without DR4', 'dr4', (g) => g.dr4Of(PROXIMA_SOURCE)],
    ['a renumbered source\'s DR4 one, without the links', 'dr4Links', (g) => g.dr4Of(RENUMBERED_DR3)],
    ['a DR4 source\'s row, without its companion', 'dr4Companion', (g) => g.dr4(PROXIMA_DR4)],
    ['a DR4 source\'s classes, without its companion', 'dr4Companion', (g) => g.dr4Class(PROXIMA_DR4)],
  ]

  it.each(questions)('is a 503, and nothing concluded from it is kept: %s', async (_, build, ask) => {
    const { bucket, state } = bucketWithout(GAIA_PREFIXES[build], 'failing')
    await expect(ask(gaiaLookup(bucket))).rejects.toSatisfy((e: unknown) => e instanceof ApiError && e.status === 503)
    state.there = true
    const answer = await ask(gaiaLookup(bucket))
    expect(answer).not.toBeNull()
    expect(answer).toEqual(await ask(gaiaLookup(fixtureBucket({ dr4: true }))))
  })

  it('isn\'t one that\'s missing: nothing is found, until it is published', async () => {
    const dr4 = bucketWithout(GAIA_PREFIXES.dr4, 'missing')
    expect(await gaiaLookup(dr4.bucket).dr4Of(PROXIMA_SOURCE)).toBeNull()
    dr4.state.there = true
    expect(await gaiaLookup(dr4.bucket).dr4Of(PROXIMA_SOURCE)).toEqual({ source: PROXIMA_DR4, by: 'dr3_neighbourhood' })
    expect(await gaiaLookup(dr4.bucket).dr4Of(RENUMBERED_DR3)).toEqual({ source: RENUMBERED_DR4, by: 'dr3_neighbourhood' })

    const companion = bucketWithout(GAIA_PREFIXES.dr4Companion, 'missing')
    expect(await gaiaLookup(companion.bucket).dr4(PROXIMA_DR4)).not.toHaveProperty(DR4_CLASS_COLUMNS[0])
    expect(await gaiaLookup(companion.bucket).dr4Class(PROXIMA_DR4)).toEqual(
      Object.fromEntries(DR4_CLASS_COLUMNS.map((c) => [c, null])))
    expect(await gaiaLookup(companion.bucket).dr4Class(PROXIMA_DR4 + 1n)).toBeNull()
    companion.state.there = true
    expect(await gaiaLookup(companion.bucket).dr4(PROXIMA_DR4)).toHaveProperty(DR4_CLASS_COLUMNS[0])
    expect((await gaiaLookup(companion.bucket).dr4Class(PROXIMA_DR4))?.[DR4_CLASS_COLUMNS[0]!]).toBeGreaterThan(0.5)
  })
})

describe('what an isolate keeps', () => {
  it('drops the least recently used past its limit', async () => {
    const map = new Map<bigint, Promise<string>>()
    const read = (value: string) => () => Promise.resolve(value)
    await remember(map, 1n, 2, read('one'))
    await remember(map, 2n, 2, read('two'))
    await remember(map, 1n, 2, read('unused'))  // 1 used again: 2 is now the oldest
    await remember(map, 3n, 2, read('three'))
    expect([...map.keys()]).toEqual([1n, 3n])
    expect(await map.get(1n)).toBe('one')
  })
})
