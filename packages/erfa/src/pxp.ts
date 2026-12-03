// Translated from ERFA 2.0.1 eraPxp (pxp.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * p-vector outer (=vector=cross) product.
 *
 * @returns a x b
 */
export function pxp(a: Vec3, b: Vec3): Vec3 {
  const xa = a[0]
  const ya = a[1]
  const za = a[2]
  const xb = b[0]
  const yb = b[1]
  const zb = b[2]
  return [ya * zb - za * yb, za * xb - xa * zb, xa * yb - ya * xb]
}
