// Translated from ERFA 2.0.1 eraPvm (pvm.c); see LICENSE.
import type { PV } from './internal.ts'
import { pm } from './pm.ts'

/**
 * Modulus of pv-vector.
 *
 * @param pv pv-vector
 * @returns [r, s]: modulus of position component, and modulus of velocity component
 */
export function pvm(pv: PV): [r: number, s: number] {
  // Distance.
  const r = pm(pv[0])

  // Speed.
  const s = pm(pv[1])

  return [r, s]
}
