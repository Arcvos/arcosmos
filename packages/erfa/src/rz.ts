// Translated from ERFA 2.0.1 eraRz (rz.c); see LICENSE.
import type { Mat3 } from './internal.ts'

/**
 * Rotate an r-matrix about the z-axis. ERFA rotates r in place; this returns the rotated
 * matrix and leaves r as it was.
 *
 * Notes:
 * 1. Calling this function with positive psi incorporates in the supplied r-matrix r an
 *    additional rotation, about the z-axis, anticlockwise as seen looking towards the
 *    origin from positive z.
 * 2. The additional rotation can be represented by this matrix:
 *
 *        (  + cos(psi)   + sin(psi)     0  )
 *        (  - sin(psi)   + cos(psi)     0  )
 *        (       0            0         1  )
 *
 * @param psi angle (radians)
 * @param r r-matrix
 * @returns r, rotated
 */
export function rz(psi: number, r: Mat3): Mat3 {
  const s = Math.sin(psi)
  const c = Math.cos(psi)
  const a00 = c * r[0][0] + s * r[1][0]
  const a01 = c * r[0][1] + s * r[1][1]
  const a02 = c * r[0][2] + s * r[1][2]
  const a10 = -s * r[0][0] + c * r[1][0]
  const a11 = -s * r[0][1] + c * r[1][1]
  const a12 = -s * r[0][2] + c * r[1][2]
  return [[a00, a01, a02], [a10, a11, a12], r[2]]
}
