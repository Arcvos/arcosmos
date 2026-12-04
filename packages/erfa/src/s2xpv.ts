// Translated from ERFA 2.0.1 eraS2xpv (s2xpv.c); see LICENSE.
import type { PV } from './internal.ts'
import { sxp } from './sxp.ts'

/**
 * Multiply a pv-vector by two scalars.
 *
 * @param s1 scalar to multiply position component by
 * @param s2 scalar to multiply velocity component by
 * @param pv pv-vector
 * @returns spv: pv-vector, p scaled by s1, v scaled by s2
 */
export function s2xpv(s1: number, s2: number, pv: PV): PV {
  return [sxp(s1, pv[0]), sxp(s2, pv[1])]
}
