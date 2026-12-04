// Translated from ERFA 2.0.1 eraPv2s (pv2s.c); see LICENSE.
import type { PV } from './internal.ts'

/**
 * Convert position/velocity from Cartesian to spherical coordinates.
 *
 * Notes:
 * 1. If the position part of pv is null, theta, phi, td and pd are indeterminate. This is
 *    handled by extrapolating the position through unit time by using the velocity part of
 *    pv. This moves the origin without changing the direction of the velocity component.
 *    If the position and velocity components of pv are both null, zeroes are returned for
 *    all six results.
 * 2. If the position is a pole, theta, td and pd are indeterminate. In such cases zeroes are
 *    returned for all three.
 *
 * @param pv pv-vector
 * @returns [theta, phi, r, td, pd, rd]: longitude angle (radians), latitude angle
 *   (radians), radial distance, and the rates of change of theta, phi and r
 */
export function pv2s(
  pv: PV,
): [theta: number, phi: number, r: number, td: number, pd: number, rd: number] {
  let theta: number, phi: number, td: number, pd: number

  // Components of position/velocity vector.
  let x = pv[0][0]
  let y = pv[0][1]
  let z = pv[0][2]
  const xd = pv[1][0]
  const yd = pv[1][1]
  const zd = pv[1][2]

  // Component of r in XY plane squared.
  let rxy2 = x * x + y * y

  // Modulus squared.
  let r2 = rxy2 + z * z

  // Modulus.
  const rtrue = Math.sqrt(r2)

  // If null vector, move the origin along the direction of movement.
  let rw = rtrue
  if (rtrue === 0.0) {
    x = xd
    y = yd
    z = zd
    rxy2 = x * x + y * y
    r2 = rxy2 + z * z
    rw = Math.sqrt(r2)
  }

  // Position and velocity in spherical coordinates.
  const rxy = Math.sqrt(rxy2)
  const xyp = x * xd + y * yd
  if (rxy2 !== 0.0) {
    theta = Math.atan2(y, x)
    phi = Math.atan2(z, rxy)
    td = (x * yd - y * xd) / rxy2
    pd = (zd * rxy2 - z * xyp) / (r2 * rxy)
  } else {
    theta = 0.0
    phi = z !== 0.0 ? Math.atan2(z, rxy) : 0.0
    td = 0.0
    pd = 0.0
  }
  const r = rtrue
  const rd = rw !== 0.0 ? (xyp + z * zd) / rw : 0.0

  return [theta, phi, r, td, pd, rd]
}
