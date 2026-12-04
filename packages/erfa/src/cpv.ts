// Translated from ERFA 2.0.1 eraCpv (cpv.c); see LICENSE.
import { cp } from './cp.ts'
import type { PV } from './internal.ts'

/**
 * Copy a position/velocity vector.
 *
 * @param pv position/velocity vector to be copied
 * @returns c: copy
 */
export function cpv(pv: PV): PV {
  return [cp(pv[0]), cp(pv[1])]
}
