import { describe, expect, it } from 'vitest'
import { KeyGuard, KnownKeys, REFUSED_TTL_MS } from '../../src/v1/key-guard.ts'
import { fakeLimiter } from '../helpers.ts'

describe('keys an isolate has refused', () => {
  it('are remembered for a minute, with why', async () => {
    const guard = new KeyGuard()
    await guard.refuse('a', 'unknown', null, fakeLimiter(true), 0)
    await guard.refuse('b', 'revoked', null, fakeLimiter(true), 0)
    expect(guard.refusal('a', REFUSED_TTL_MS - 1)).toBe('unknown')
    expect(guard.refusal('b', REFUSED_TTL_MS - 1)).toBe('revoked')
    expect(guard.refusal('a', REFUSED_TTL_MS)).toBeUndefined()
    expect(guard.refusal('c', 0)).toBeUndefined()
  })

  it('are never more than the most it keeps, the oldest going first', async () => {
    const guard = new KeyGuard(3)
    for (const digest of ['a', 'b', 'c', 'd']) await guard.refuse(digest, 'unknown', null, fakeLimiter(true), 0)
    expect(['a', 'b', 'c', 'd'].map((digest) => guard.refusal(digest, 1))).toEqual([undefined, 'unknown', 'unknown', 'unknown'])
  })
})

describe('addresses that send keys that don\'t work', () => {
  it('are over the limit for a minute once the limiter says so, each on its own', async () => {
    const guard = new KeyGuard()
    await guard.refuse('a', 'unknown', '203.0.113.1', fakeLimiter(true), 0)
    expect(guard.isFlooding('203.0.113.1', 1)).toBe(false)
    await guard.refuse('b', 'unknown', '203.0.113.1', fakeLimiter(false), 0)
    expect(guard.isFlooding('203.0.113.1', 59_999)).toBe(true)
    expect(guard.isFlooding('203.0.113.2', 1)).toBe(false)
    expect(guard.isFlooding('203.0.113.1', 60_000)).toBe(false)
  })

  it('are counted by address, and a request without one isn\'t counted', async () => {
    const limiter = fakeLimiter(false)
    const guard = new KeyGuard()
    await guard.refuse('a', 'unknown', null, limiter, 0)
    await guard.refuse('b', 'unknown', '203.0.113.1', limiter, 0)
    expect(limiter.keys).toEqual(['203.0.113.1'])
  })
})

describe('the list of keys without a tag', () => {
  it('is read at most once a minute', async () => {
    const known = new KnownKeys()
    let reads = 0
    const read = async () => (reads++, ['old'])
    expect(await known.has('old', 0, read)).toBe(true)
    expect(await known.has('invented', 59_999, read)).toBe(false)
    expect(reads).toBe(1)
    expect(await known.has('invented', 60_000, read)).toBe(false)
    expect(reads).toBe(2)
  })

  it('has a key looked up while the first list is still being read, and reads it once', async () => {
    const known = new KnownKeys()
    let answer!: (digests: string[]) => void
    let reads = 0
    const read = () => (reads++, new Promise<string[]>((resolve) => { answer = resolve }))
    const first = known.has('invented', 0, read)
    expect(await known.has('perhaps good', 1, read)).toBe(true)
    answer(['old'])
    expect(await first).toBe(false)
    expect(reads).toBe(1)
  })

  it('is read again after a read that failed', async () => {
    const known = new KnownKeys()
    await expect(known.has('old', 0, async () => { throw new Error('no database') })).rejects.toThrow('no database')
    expect(await known.has('old', 1, async () => ['old'])).toBe(true)
  })
})
