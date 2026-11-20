// The response cache's keys and versions (src/v1/cache.ts). No database.
import { describe, expect, it } from 'vitest'
import { SETTLE_MS, cacheKey, dataVersion } from '../../src/v1/cache.ts'

const base = 'https://api.arcosmos.space/api/v1'

describe('cache keys', () => {
  it('sort query parameters, so equivalent requests share an entry', () => {
    const key = cacheKey(`${base}/sky/cone?ra=10&dec=-5&radius=30%20arcsec`, 'v')
    expect(cacheKey(`${base}/sky/cone?radius=30+arcsec&dec=-5&ra=10`, 'v')).toBe(key)
    expect(cacheKey(`${base}/sky/cone?dec=-5&radius=30%20arcsec&ra=10`, 'v')).toBe(key)
  })

  it('keep the order of a repeated parameter\'s values', () => {
    expect(cacheKey(`${base}/stars?b=1&a=2&a=1`, 'v')).toBe(`https://api.arcosmos.space/_cache/v/api/v1/stars?a=2&a=1&b=1`)
    expect(cacheKey(`${base}/stars?a=1&a=2`, 'v')).not.toBe(cacheKey(`${base}/stars?a=2&a=1`, 'v'))
  })

  it('tell paths, values and an empty query apart', () => {
    expect(cacheKey(`${base}/objects/Sun`, 'v')).toBe('https://api.arcosmos.space/_cache/v/api/v1/objects/Sun')
    expect(cacheKey(`${base}/objects/Sun?`, 'v')).toBe(cacheKey(`${base}/objects/Sun`, 'v'))
    expect(cacheKey(`${base}/objects/Sun`, 'v')).not.toBe(cacheKey(`${base}/objects/Vega`, 'v'))
    expect(cacheKey(`${base}/stars?limit=1`, 'v')).not.toBe(cacheKey(`${base}/stars?limit=2`, 'v'))
  })

  it('change with the version', () => {
    expect(cacheKey(`${base}/objects/Sun`, 'a.1')).not.toBe(cacheKey(`${base}/objects/Sun`, 'b.1'))
    expect(cacheKey(`${base}/objects/Sun`, 'a.1')).not.toBe(cacheKey(`${base}/objects/Sun`, 'a.2'))
  })
})

describe('the data version', () => {
  it('is when the data last changed', () => {
    expect(dataVersion(1_000, 1_000 + SETTLE_MS)).toBe('1000')
    expect(dataVersion(0, Date.now())).toBe('0')
  })

  it('is missing until a change has settled, so nothing is cached meanwhile', () => {
    expect(dataVersion(1_000, 1_000)).toBeNull()
    expect(dataVersion(1_000, 1_000 + SETTLE_MS - 1)).toBeNull()
  })
})
