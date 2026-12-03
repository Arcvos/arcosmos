// Translated from ERFA 2.0.1 eraZr (zr.c); see LICENSE.
import type { Mat3 } from './internal.ts'

/**
 * Initialize an r-matrix to the null matrix. ERFA sets its argument in place; this returns
 * a new null matrix.
 *
 * @returns r: r-matrix
 */
export function zr(): Mat3 {
  return [
    [0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0],
  ]
}
