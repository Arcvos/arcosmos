// Translated from ERFA 2.0.1 eraAf2a (af2a.c); see LICENSE.
import { DAS2R } from './constants.ts'

/**
 * Convert degrees, arcminutes, arcseconds to radians.
 *
 * Notes:
 * 1. The result is computed even if any of the range checks fail.
 * 2. Negative ideg, iamin and/or asec produce a warning status, but the absolute value is
 *    used in the conversion.
 * 3. If there are multiple errors, the status value reflects only the first, the smallest
 *    taking precedence.
 *
 * @param s sign: '-' = negative, otherwise positive
 * @param ideg degrees (an integer in C)
 * @param iamin arcminutes (an integer in C)
 * @param asec arcseconds
 * @returns [rad, status]: angle in radians, and status: 0 = OK, 1 = ideg outside range
 *   0-359, 2 = iamin outside range 0-59, 3 = asec outside range 0-59.999...
 */
export function af2a(
  s: string,
  ideg: number,
  iamin: number,
  asec: number,
): [rad: number, status: number] {
  // Compute the interval.
  const rad =
    (s === '-' ? -1.0 : 1.0) *
    (60.0 * (60.0 * Math.abs(ideg) + Math.abs(iamin)) + Math.abs(asec)) *
    DAS2R

  // Validate arguments and return status.
  if (ideg < 0 || ideg > 359) return [rad, 1]
  if (iamin < 0 || iamin > 59) return [rad, 2]
  if (asec < 0.0 || asec >= 60.0) return [rad, 3]
  return [rad, 0]
}
