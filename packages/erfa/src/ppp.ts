// Translated from ERFA 2.0.1 eraPpp (ppp.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * P-vector addition.
 *
 * @param a first p-vector
 * @param b second p-vector
 * @returns apb: a + b
 */
export function ppp(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
