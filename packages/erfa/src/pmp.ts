// Translated from ERFA 2.0.1 eraPmp (pmp.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * P-vector subtraction.
 *
 * @param a first p-vector
 * @param b second p-vector
 * @returns amb: a - b
 */
export function pmp(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
