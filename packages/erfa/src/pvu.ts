// Translated from ERFA 2.0.1 eraPvu (pvu.c); see LICENSE.
import { cp } from './cp.ts'
import type { PV } from './internal.ts'
import { ppsp } from './ppsp.ts'

/**
 * Update a pv-vector.
 *
 * Notes:
 * 1. "Update" means "refer the position component of the vector to a new date dt time units
 *    from the existing date".
 * 2. The time units of dt must match those of the velocity.
 *
 * @param dt time interval
 * @param pv pv-vector
 * @returns upv: p updated, v unchanged
 */
export function pvu(dt: number, pv: PV): PV {
  return [ppsp(pv[0], dt, pv[1]), cp(pv[1])]
}
