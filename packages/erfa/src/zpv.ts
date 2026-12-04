// Translated from ERFA 2.0.1 eraZpv (zpv.c); see LICENSE.
import type { PV } from './internal.ts'
import { zp } from './zp.ts'

/**
 * Zero a pv-vector. ERFA zeroes its argument in place; this returns a new zero pv-vector.
 *
 * @returns pv: zero pv-vector
 */
export function zpv(): PV {
  return [zp(), zp()]
}
