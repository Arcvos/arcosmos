// Translated from ERFA 2.0.1 eraTf2a (tf2a.c); see LICENSE.
import { DS2R } from './constants.ts'

/**
 * Convert hours, minutes, seconds to radians.
 *
 * Notes:
 * 1. The result is computed even if any of the range checks fail.
 * 2. Negative ihour, imin and/or sec produce a warning status, but the absolute value is
 *    used in the conversion.
 * 3. If there are multiple errors, the status value reflects only the first, the smallest
 *    taking precedence.
 *
 * @param s sign: '-' = negative, otherwise positive
 * @param ihour hours (an integer in C)
 * @param imin minutes (an integer in C)
 * @param sec seconds
 * @returns [rad, status]: angle in radians, and status: 0 = OK, 1 = ihour outside range
 *   0-23, 2 = imin outside range 0-59, 3 = sec outside range 0-59.999...
 */
export function tf2a(
  s: string,
  ihour: number,
  imin: number,
  sec: number,
): [rad: number, status: number] {
  // Compute the interval.
  const rad =
    (s === '-' ? -1.0 : 1.0) *
    (60.0 * (60.0 * Math.abs(ihour) + Math.abs(imin)) + Math.abs(sec)) *
    DS2R

  // Validate arguments and return status.
  if (ihour < 0 || ihour > 23) return [rad, 1]
  if (imin < 0 || imin > 59) return [rad, 2]
  if (sec < 0.0 || sec >= 60.0) return [rad, 3]
  return [rad, 0]
}
