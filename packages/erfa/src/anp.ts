// Translated from ERFA 2.0.1 eraAnp (anp.c); see LICENSE.
import { D2PI } from './constants.ts'
import { fmod } from './internal.ts'

/**
 * Normalize angle into the range 0 <= a < 2pi.
 *
 * @param a angle (radians)
 * @returns angle in range 0-2pi
 */
export function anp(a: number): number {
  let w = fmod(a, D2PI)
  if (w < 0) w += D2PI
  return w
}
