// Translated from ERFA 2.0.1 eraCp (cp.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * Copy a p-vector.
 *
 * @param p p-vector to be copied
 * @returns c: copy
 */
export function cp(p: Vec3): Vec3 {
  return [p[0], p[1], p[2]]
}
