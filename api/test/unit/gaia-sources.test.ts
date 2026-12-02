// The request's Gaia lookup (src/v1/gaia-sources.ts): what it reads from the bucket, and
// what the isolate keeps of it between requests. Each test binds a bucket of its own, so
// nothing kept by one test reaches another.
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/v1/envelope.ts'
import { gaiaLookup, remember } from '../../src/v1/gaia-sources.ts'
import { PROXIMA_SOURCE, UNNAMED_SOURCE, fixtureBucket } from '../gaia-fixture.ts'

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
