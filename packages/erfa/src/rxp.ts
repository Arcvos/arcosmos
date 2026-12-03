// Translated from ERFA 2.0.1 eraRxp (rxp.c); see LICENSE.
import { cp } from './cp.ts'
import type { Mat3, Vec3 } from './internal.ts'

/**
 * Multiply a p-vector by an r-matrix.
 *
 * @param r r-matrix
 * @param p p-vector
 * @returns rp: r * p
 */
export function rxp(r: Mat3, p: Vec3): Vec3 {
  const wrp: [number, number, number] = [0.0, 0.0, 0.0]

  for (let j = 0; j < 3; j++) {
    let w = 0.0
    for (let i = 0; i < 3; i++) {
      w += r[j]![i]! * p[i]!
    }
    wrp[j] = w
  }

  return cp(wrp)
}
