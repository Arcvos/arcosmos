// Translated from ERFA 2.0.1 eraPas (pas.c); see LICENSE.

/**
 * Position-angle from spherical coordinates.
 *
 * Notes:
 * 1. The result is the bearing (position angle), in radians, of point B with respect to
 *    point A. It is in the range -pi to +pi. The sense is such that if B is a small distance
 *    "east" of point A, the bearing is approximately +pi/2.
 * 2. Zero is returned if the two points are coincident.
 *
 * @param al longitude of point A (e.g. RA) in radians
 * @param ap latitude of point A (e.g. Dec) in radians
 * @param bl longitude of point B
 * @param bp latitude of point B
 * @returns position angle of B with respect to A
 */
export function pas(al: number, ap: number, bl: number, bp: number): number {
  const dl = bl - al
  const y = Math.sin(dl) * Math.cos(bp)
  const x = Math.sin(bp) * Math.cos(ap) - Math.cos(bp) * Math.sin(ap) * Math.cos(dl)
  const pa = x !== 0.0 || y !== 0.0 ? Math.atan2(y, x) : 0.0

  return pa
}
