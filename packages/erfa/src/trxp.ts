// Translated from ERFA 2.0.1 eraTrxp (trxp.c); see LICENSE.
import type { Mat3, Vec3 } from './internal.ts'
import { rxp } from './rxp.ts'
import { tr } from './tr.ts'

/**
 * Multiply a p-vector by the transpose of an r-matrix.
 *
 * @param r r-matrix
 * @param p p-vector
 * @returns trp: r^T * p
 */
export function trxp(r: Mat3, p: Vec3): Vec3 {
  // ERFA's local tr, renamed: tr is the function.
  const rt = tr(r)

  return rxp(rt, p)
}
