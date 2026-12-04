// Translated from ERFA 2.0.1 eraPvdpv (pvdpv.c); see LICENSE.
import type { PV } from './internal.ts'
import { pdp } from './pdp.ts'

/**
 * Inner (=scalar=dot) product of two pv-vectors.
 *
 * Note: if the position and velocity components of the two pv-vectors are ( ap, av ) and
 * ( bp, bv ), the result, a . b, is the pair of numbers ( ap . bp , ap . bv + av . bp ). The
 * two numbers are the dot-product of the two p-vectors and its derivative.
 *
 * @param a first pv-vector
 * @param b second pv-vector
 * @returns adb: a . b (see note)
 */
export function pvdpv(a: PV, b: PV): [number, number] {
  // a . b = constant part of result.
  const adb0 = pdp(a[0], b[0])

  // a . bdot
  const adbd = pdp(a[0], b[1])

  // adot . b
  const addb = pdp(a[1], b[0])

  // Velocity part of result.
  const adb1 = adbd + addb

  return [adb0, adb1]
}
