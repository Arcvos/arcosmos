// Translated from ERFA 2.0.1 eraSxpv (sxpv.c); see LICENSE.
import type { PV } from './internal.ts'
import { s2xpv } from './s2xpv.ts'

/**
 * Multiply a pv-vector by a scalar.
 *
 * @param s scalar
 * @param pv pv-vector
 * @returns spv: s * pv
 */
export function sxpv(s: number, pv: PV): PV {
  return s2xpv(s, s, pv)
}
