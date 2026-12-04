import { describe, expect, it } from 'vitest'
import { FAST_MOVER_MAS_YR, REACH_MARGIN, REACH_SLACK_DEG, pixelReachDeg, positionProblem } from '../../src/v1/match.ts'

describe('a position to match', () => {
  it('takes the whole sky, and any epoch from 1900 to 2100', () => {
    for (const p of [{ ra: 0, dec: -90 }, { ra: 359.999999, dec: 90 }, { ra: 10, dec: 0, epoch: 1900 }, { ra: 10, dec: 0, epoch: 2100 }]) {
      expect(positionProblem(p)).toBeNull()
    }
  })

  it('says what is out of range', () => {
    expect(positionProblem({ ra: 360, dec: 0 })).toMatch(/^ra must be/)
    expect(positionProblem({ ra: -0.1, dec: 0 })).toMatch(/^ra must be/)
    expect(positionProblem({ ra: 10, dec: 90.5 })).toMatch(/^dec must be/)
    expect(positionProblem({ ra: 10, dec: 0, epoch: 1899.9 })).toMatch(/^epoch must be/)
  })
})

describe('how far the pixel search reaches', () => {
  it('is the radius at J2000, and grows by the fast movers\' bound, with a margin, for each year away from it', () => {
    const radius = 2 / 3600
    expect(pixelReachDeg(radius, 2000)).toBe(radius)
    const sixteenYears = (REACH_MARGIN * FAST_MOVER_MAS_YR * 16) / 3_600_000 + REACH_SLACK_DEG
    expect(pixelReachDeg(radius, 2016)).toBeCloseTo(radius + sixteenYears, 12)
    expect(pixelReachDeg(radius, 1984)).toBeCloseTo(radius + sixteenYears, 12)
    expect(REACH_MARGIN).toBeGreaterThan(1)
  })
})
