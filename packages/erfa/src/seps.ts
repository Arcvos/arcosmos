// Translated from ERFA 2.0.1 eraSeps (seps.c); see LICENSE.
import { s2c } from './s2c.ts'
import { sepp } from './sepp.ts'

/**
 * Angular separation between two sets of spherical coordinates.
 *
 * @param al first longitude (radians)
 * @param ap first latitude (radians)
 * @param bl second longitude (radians)
 * @param bp second latitude (radians)
 * @returns angular separation (radians)
 */
export function seps(al: number, ap: number, bl: number, bp: number): number {
  // Spherical to Cartesian.
  const ac = s2c(al, ap)
  const bc = s2c(bl, bp)
  // Angle between the vectors.
  return sepp(ac, bc)
}
