// Translated from ERFA 2.0.1 eraS2pv (s2pv.c); see LICENSE.
import type { PV } from './internal.ts'

/**
 * Convert position/velocity from spherical to Cartesian coordinates.
 *
 * @param theta longitude angle (radians)
 * @param phi latitude angle (radians)
 * @param r radial distance
 * @param td rate of change of theta
 * @param pd rate of change of phi
 * @param rd rate of change of r
 * @returns pv: pv-vector
 */
export function s2pv(theta: number, phi: number, r: number, td: number, pd: number, rd: number): PV {
  const st = Math.sin(theta)
  const ct = Math.cos(theta)
  const sp = Math.sin(phi)
  const cp = Math.cos(phi)
  const rcp = r * cp
  const x = rcp * ct
  const y = rcp * st
  const rpd = r * pd
  const w = rpd * sp - cp * rd

  return [
    [x, y, r * sp],
    [-y * td - w * ct, x * td - w * st, rpd * cp + sp * rd],
  ]
}
