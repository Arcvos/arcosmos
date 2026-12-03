// Translated from ERFA 2.0.1 eraSepp (sepp.c); see LICENSE.
import type { Vec3 } from './internal.ts'
import { pdp } from './pdp.ts'
import { pm } from './pm.ts'
import { pxp } from './pxp.ts'

/**
 * Angular separation between two p-vectors.
 *
 * Notes:
 * 1. If either vector is null, a zero result is returned.
 * 2. The angular separation is most simply formulated in terms of scalar product. However,
 *    this gives poor accuracy for angles near zero and pi. The present algorithm uses both
 *    cross product and dot product, to deliver full accuracy whatever the size of the angle.
 *
 * @param a first p-vector (not necessarily unit length)
 * @param b second p-vector (not necessarily unit length)
 * @returns angular separation (radians, always positive)
 */
export function sepp(a: Vec3, b: Vec3): number {
  // Sine of angle between the vectors, multiplied by the two moduli.
  const axb = pxp(a, b)
  const ss = pm(axb)
  // Cosine of the angle, multiplied by the two moduli.
  const cs = pdp(a, b)
  // The angle.
  return ss !== 0.0 || cs !== 0.0 ? Math.atan2(ss, cs) : 0.0
}
