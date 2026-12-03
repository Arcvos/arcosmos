// Translated from ERFA 2.0.1 eraC2s (c2s.c); see LICENSE.
import type { Vec3 } from './internal.ts'

/**
 * P-vector to spherical coordinates.
 *
 * Notes:
 * 1. The vector p can have any magnitude; only its direction is used.
 * 2. If p is null, zero theta and phi are returned.
 * 3. At either pole, zero theta is returned.
 *
 * @param p p-vector
 * @returns [theta, phi]: longitude angle and latitude angle (radians)
 */
export function c2s(p: Vec3): [theta: number, phi: number] {
  const x = p[0]
  const y = p[1]
  const z = p[2]
  const d2 = x * x + y * y
  const theta = d2 === 0.0 ? 0.0 : Math.atan2(y, x)
  const phi = z === 0.0 ? 0.0 : Math.atan2(z, Math.sqrt(d2))
  return [theta, phi]
}
