// Translated from ERFA 2.0.1 eraCr (cr.c); see LICENSE.
import { cp } from './cp.ts'
import type { Mat3 } from './internal.ts'

/**
 * Copy an r-matrix.
 *
 * @param r r-matrix to be copied
 * @returns c: copy
 */
export function cr(r: Mat3): Mat3 {
  return [cp(r[0]), cp(r[1]), cp(r[2])]
}
