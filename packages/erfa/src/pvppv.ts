// Translated from ERFA 2.0.1 eraPvppv (pvppv.c); see LICENSE.
import type { PV } from './internal.ts'
import { ppp } from './ppp.ts'

/**
 * Add one pv-vector to another.
 *
 * @param a first pv-vector
 * @param b second pv-vector
 * @returns apb: a + b
 */
export function pvppv(a: PV, b: PV): PV {
  return [ppp(a[0], b[0]), ppp(a[1], b[1])]
}
