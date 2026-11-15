import { describe, expect, it } from 'vitest'
import { pixelAt, separationDeg } from '../../src/gaia/healpix.ts'
import { coneRanges } from '../../src/v1/cone.ts'

const RAD = Math.PI / 180

/** The position `distanceDeg` from (ra, dec) toward `bearingDeg` (east of north). */
function offset(ra: number, dec: number, distanceDeg: number, bearingDeg: number): [number, number] {
  const d = distanceDeg * RAD, b = bearingDeg * RAD, phi1 = dec * RAD, lambda1 = ra * RAD
  const phi2 = Math.asin(Math.sin(phi1) * Math.cos(d) + Math.cos(phi1) * Math.sin(d) * Math.cos(b))
  const lambda2 = lambda1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(phi1), Math.cos(d) - Math.sin(phi1) * Math.sin(phi2))
  return [((lambda2 / RAD) % 360 + 360) % 360, phi2 / RAD]
}

const inRanges = (pixel: number, ranges: [bigint, bigint][]) =>
  ranges.some(([lo, hi]) => BigInt(pixel) >= lo && BigInt(pixel) <= hi)

describe('cone pixel ranges', () => {
  const cones: [string, number, number, number][] = [
    ['tiny', 150, 60, 1 / 3600],
    ['arcminutes', 10.684708, 41.26875, 5 / 60],
    ['one degree', 80.894167, -69.756111, 1],
    ['across RA 0/360', 359.95, 10, 20 / 60],
    ['around the north pole', 123.4, 89.7, 0.5],
    ['around the south pole', 0, -89.9, 0.3],
  ]

  for (const [name, ra, dec, radius] of cones) {
    it(`covers every point of a cone: ${name}`, () => {
      const ranges = coneRanges(ra, dec, radius)
      expect(ranges.length).toBeGreaterThan(0)
      // The center, and points just inside the edge in 72 directions and halfway out.
      const points: [number, number][] = [[ra, dec]]
      for (let bearing = 0; bearing < 360; bearing += 5) {
        points.push(offset(ra, dec, radius * 0.999, bearing), offset(ra, dec, radius * 0.5, bearing))
      }
      for (const [pRa, pDec] of points) {
        expect(separationDeg(ra, dec, pRa, pDec)).toBeLessThanOrEqual(radius)
        expect(inRanges(pixelAt(10, pRa, pDec), ranges), `(${pRa}, ${pDec}) not covered`).toBe(true)
      }
    })
  }

  it('returns sorted, disjoint ranges of order-10 pixels', () => {
    const ranges = coneRanges(80.894167, -69.756111, 1)
    for (let i = 1; i < ranges.length; i++) expect(ranges[i][0]).toBeGreaterThan(ranges[i - 1][1] + 1n)
    for (const [lo, hi] of ranges) {
      expect(lo).toBeGreaterThanOrEqual(0n)
      expect(hi).toBeLessThan(12n * 4n ** 10n)
    }
  })
})

describe('angular separation', () => {
  it('measures great-circle angles', () => {
    expect(separationDeg(0, 0, 0, 1)).toBeCloseTo(1, 12)
    expect(separationDeg(359.9, 0, 0.1, 0)).toBeCloseTo(0.2, 9)
    expect(separationDeg(10, 89.9, 190, 89.9)).toBeCloseTo(0.2, 9)
    expect(separationDeg(10, 20, 10, 20)).toBe(0)
  })
})
