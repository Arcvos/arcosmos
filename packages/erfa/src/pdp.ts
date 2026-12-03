// Translated from ERFA 2.0.1 eraPdp (pdp.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * p-vector inner (=scalar=dot) product.
 *
 * @returns a . b
 */
export function pdp(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
