// Translated from ERFA 2.0.1 eraPvmpv (pvmpv.c); see LICENSE.
import type { PV } from './internal.ts'
import { pmp } from './pmp.ts'

/**
 * Subtract one pv-vector from another.
 *
 * @param a first pv-vector
 * @param b second pv-vector
 * @returns amb: a - b
 */
export function pvmpv(a: PV, b: PV): PV {
  return [pmp(a[0], b[0]), pmp(a[1], b[1])]
}
