// Translated from ERFA 2.0.1 eraSxp (sxp.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * Multiply a p-vector by a scalar.
 *
 * @param s scalar
 * @param p p-vector
 * @returns sp: s * p
 */
export function sxp(s: number, p: Vec3): Vec3 {
  return [s * p[0], s * p[1], s * p[2]]
}
