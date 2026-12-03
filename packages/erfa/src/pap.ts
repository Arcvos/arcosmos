// Translated from ERFA 2.0.1 eraPap (pap.c); see LICENSE.
import type { Vec3 } from './internal.ts'
import { pdp } from './pdp.ts'
import { pm } from './pm.ts'
import { pmp } from './pmp.ts'
import { pn } from './pn.ts'
import { pxp } from './pxp.ts'

/**
 * Position-angle from two p-vectors.
 *
 * Notes:
 * 1. The result is the position angle, in radians, of direction b with respect to direction
 *    a. It is in the range -pi to +pi. The sense is such that if b is a small distance
 *    "north" of a the position angle is approximately zero, and if b is a small distance
 *    "east" of a the position angle is approximately +pi/2.
 * 2. The vectors a and b need not be of unit length.
 * 3. Zero is returned if the two directions are the same or if either vector is null.
 * 4. If vector a is at a pole, the result is ill-defined.
 *
 * @param a direction of reference point
 * @param b direction of point whose PA is required
 * @returns position angle of b with respect to a (radians)
 */
export function pap(a: Vec3, b: Vec3): number {
  let st: number, ct: number

  const [am, au] = pn(a)

  const bm = pm(b)

  if (am === 0.0 || bm === 0.0) {
    st = 0.0
    ct = 1.0
  } else {
    const xa = a[0]
    const ya = a[1]
    const za = a[2]
    const eta: Vec3 = [-xa * za, -ya * za, xa * xa + ya * ya]

    const xi = pxp(eta, au)

    const a2b = pmp(b, a)

    st = pdp(a2b, xi)
    ct = pdp(a2b, eta)

    if (st === 0.0 && ct === 0.0) ct = 1.0
  }

  const pa = Math.atan2(st, ct)

  return pa
}
