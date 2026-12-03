// Translated from ERFA 2.0.1 eraZp (zp.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * Zero a p-vector. ERFA zeroes its argument in place; this returns a new zero p-vector.
 *
 * @returns p: zero p-vector
 */
export function zp(): Vec3 {
  return [0.0, 0.0, 0.0]
}
