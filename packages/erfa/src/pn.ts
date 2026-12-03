// Translated from ERFA 2.0.1 eraPn (pn.c); see LICENSE.
import type { Vec3 } from './internal.ts'
import { pm } from './pm.ts'
import { sxp } from './sxp.ts'
import { zp } from './zp.ts'

/**
 * Convert a p-vector into modulus and unit vector.
 *
 * Notes:
 * 1. If p is null, the result is null. Otherwise the result is a unit vector.
 *
 * @param p p-vector
 * @returns [r, u]: modulus and unit vector
 */
export function pn(p: Vec3): [r: number, u: Vec3] {
  let u: Vec3
  const w = pm(p)
  if (w === 0.0) {
    u = zp()
  } else {
    u = sxp(1.0 / w, p)
  }
  const r = w
  return [r, u]
}
