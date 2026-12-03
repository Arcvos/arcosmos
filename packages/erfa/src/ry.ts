// Translated from ERFA 2.0.1 eraRy (ry.c); see LICENSE.
import type { Mat3 } from './internal.ts'

/**
 * Rotate an r-matrix about the y-axis. ERFA rotates r in place; this returns the rotated
 * matrix and leaves r as it was.
 *
 * Notes:
 * 1. Calling this function with positive theta incorporates in the supplied r-matrix r an
 *    additional rotation, about the y-axis, anticlockwise as seen looking towards the
 *    origin from positive y.
 * 2. The additional rotation can be represented by this matrix:
 *
 *        (  + cos(theta)     0      - sin(theta)  )
 *        (       0           1           0        )
 *        (  + sin(theta)     0      + cos(theta)  )
 *
 * @param theta angle (radians)
 * @param r r-matrix
 * @returns r, rotated
 */
export function ry(theta: number, r: Mat3): Mat3 {
  const s = Math.sin(theta)
  const c = Math.cos(theta)
  const a00 = c * r[0][0] - s * r[2][0]
  const a01 = c * r[0][1] - s * r[2][1]
  const a02 = c * r[0][2] - s * r[2][2]
  const a20 = s * r[0][0] + c * r[2][0]
  const a21 = s * r[0][1] + c * r[2][1]
  const a22 = s * r[0][2] + c * r[2][2]
  return [[a00, a01, a02], r[1], [a20, a21, a22]]
}
