// Translated from ERFA 2.0.1 eraRxr (rxr.c); see LICENSE.
import { cr } from './cr.ts'
import type { Mat3 } from './internal.ts'

/**
 * Multiply two r-matrices.
 *
 * @param a first r-matrix
 * @param b second r-matrix
 * @returns atb: a * b
 */
export function rxr(a: Mat3, b: Mat3): Mat3 {
  const wm: [[number, number, number], [number, number, number], [number, number, number]] = [
    [0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0],
  ]

  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let w = 0.0
      for (let k = 0; k < 3; k++) {
        w += a[i]![k]! * b[k]![j]!
      }
      wm[i]![j] = w
    }
  }
  return cr(wm)
}
