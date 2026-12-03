// Translated from ERFA 2.0.1 eraPm (pm.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * Modulus of p-vector.
 *
 * @returns modulus
 */
export function pm(p: Vec3): number {
  return Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2])
}
