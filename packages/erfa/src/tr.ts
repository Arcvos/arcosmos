// Translated from ERFA 2.0.1 eraTr (tr.c); see LICENSE.
import { cr } from './cr.ts'
import type { Mat3 } from './internal.ts'

/**
 * Transpose an r-matrix.
 *
 * @param r r-matrix
 * @returns rt: transpose
 */
export function tr(r: Mat3): Mat3 {
  const wm: [[number, number, number], [number, number, number], [number, number, number]] = [
    [0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0],
  ]

  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      wm[i]![j] = r[j]![i]!
    }
  }
  return cr(wm)
}
