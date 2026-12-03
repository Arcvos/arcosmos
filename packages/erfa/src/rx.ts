// Translated from ERFA 2.0.1 eraRx (rx.c); see LICENSE.
import type { Mat3 } from './internal.ts'

/**
 * Rotate an r-matrix about the x-axis. ERFA rotates r in place; this returns the rotated
 * matrix and leaves r as it was.
 *
 * Notes:
 * 1. Calling this function with positive phi incorporates in the supplied r-matrix r an
 *    additional rotation, about the x-axis, anticlockwise as seen looking towards the
 *    origin from positive x.
 * 2. The additional rotation can be represented by this matrix:
 *
 *        (  1        0            0      )
 *        (  0   + cos(phi)   + sin(phi)  )
 *        (  0   - sin(phi)   + cos(phi)  )
 *
 * @param phi angle (radians)
 * @param r r-matrix
 * @returns r, rotated
 */
export function rx(phi: number, r: Mat3): Mat3 {
  const s = Math.sin(phi)
  const c = Math.cos(phi)
  const a10 = c * r[1][0] + s * r[2][0]
  const a11 = c * r[1][1] + s * r[2][1]
  const a12 = c * r[1][2] + s * r[2][2]
  const a20 = -s * r[1][0] + c * r[2][0]
  const a21 = -s * r[1][1] + c * r[2][1]
  const a22 = -s * r[1][2] + c * r[2][2]
  return [r[0], [a10, a11, a12], [a20, a21, a22]]
}
