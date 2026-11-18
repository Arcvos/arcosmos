// Quota months and costs (src/v1/period.ts, src/v1/quota.ts). No database.
import { describe, expect, it } from 'vitest'
import { periodEnd, periodOf } from '../../src/v1/period.ts'
import { batchCost, countsToward } from '../../src/v1/quota.ts'

describe('quota months', () => {
  it('are calendar months in UTC', () => {
    expect(periodOf(new Date('2026-11-18T12:00:00Z'))).toBe('2026-11-01')
    expect(periodOf(new Date('2026-11-30T23:59:59.999Z'))).toBe('2026-11-01')
    expect(periodOf(new Date('2026-12-01T00:00:00Z'))).toBe('2026-12-01')
    // Late on Nov 30 in Chicago is already December in UTC.
    expect(periodOf(new Date('2026-11-30T20:00:00-06:00'))).toBe('2026-12-01')
  })

  it('reset when the next month starts, across a year', () => {
    expect(periodEnd(new Date('2026-11-18T12:00:00Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(periodEnd(new Date('2026-12-31T23:59:59Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })
})

describe('what a request costs', () => {
  it('is one per 10 identifiers of a batch resolve, rounded up, and at least one', () => {
    expect([0, 1, 10, 11, 25, 100].map(batchCost)).toEqual([1, 1, 1, 2, 3, 10])
  })

  it('is nothing for a 429 or a 5xx', () => {
    expect([200, 300, 400, 404, 422].every(countsToward)).toBe(true)
    expect([429, 500, 503].some(countsToward)).toBe(false)
  })
})
