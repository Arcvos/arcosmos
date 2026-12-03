// Translated from ERFA 2.0.1 eraS2c (s2c.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * Convert spherical coordinates to Cartesian.
 *
 * @param theta longitude angle (radians)
 * @param phi latitude angle (radians)
 * @returns c: direction cosines
 */
export function s2c(theta: number, phi: number): Vec3 {
  const cp = Math.cos(phi)
  return [Math.cos(theta) * cp, Math.sin(theta) * cp, Math.sin(phi)]
}
