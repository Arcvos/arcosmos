// Translated from ERFA 2.0.1 eraPpsp (ppsp.c); see LICENSE.
import type { Vec3 } from './internal.ts'
import { ppp } from './ppp.ts'
import { sxp } from './sxp.ts'

/**
 * P-vector plus scaled p-vector.
 *
 * @param a first p-vector
 * @param s scalar (multiplier for b)
 * @param b second p-vector
 * @returns apsb: a + s*b
 */
export function ppsp(a: Vec3, s: number, b: Vec3): Vec3 {
  // s*b.
  const sb = sxp(s, b)

  // a + s*b.
  return ppp(a, sb)
}
