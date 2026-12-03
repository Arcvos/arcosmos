// Translated from ERFA 2.0.1 eraAnpm (anpm.c); see LICENSE.
import { D2PI, DPI } from './constants.ts'
import { dsign, fmod } from './internal.ts'

/**
 * Normalize angle into the range -pi <= a < +pi.
 *
 * @param a angle (radians)
 * @returns angle in range +/-pi
 */
export function anpm(a: number): number {
  let w = fmod(a, D2PI)
  if (Math.abs(w) >= DPI) w -= dsign(D2PI, a)
  return w
}
