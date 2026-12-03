// Translated from ERFA 2.0.1 eraIr (ir.c); see LICENSE.
import type { Mat3 } from './internal.ts'

/**
 * Initialize an r-matrix to the identity matrix. ERFA sets its argument in place; this
 * returns a new identity matrix.
 *
 * @returns r: r-matrix
 */
export function ir(): Mat3 {
  return [
    [1.0, 0.0, 0.0],
    [0.0, 1.0, 0.0],
    [0.0, 0.0, 1.0],
  ]
}
