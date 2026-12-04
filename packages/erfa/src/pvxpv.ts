// Translated from ERFA 2.0.1 eraPvxpv (pvxpv.c); see LICENSE.
import { cpv } from './cpv.ts'
import type { PV } from './internal.ts'
import { ppp } from './ppp.ts'
import { pxp } from './pxp.ts'

/**
 * Outer (=vector=cross) product of two pv-vectors.
 *
 * Notes:
 * 1. If the position and velocity components of the two pv-vectors are ( ap, av ) and
 *    ( bp, bv ), the result, a x b, is the pair of vectors ( ap x bp, ap x bv + av x bp ).
 *    The two vectors are the cross-product of the two p-vectors and its derivative.
 *
 * @param a first pv-vector
 * @param b second pv-vector
 * @returns axb: a x b
 */
export function pvxpv(a: PV, b: PV): PV {
  // Make copies of the inputs.
  const wa = cpv(a)
  const wb = cpv(b)

  // a x b = position part of result.
  const axb0 = pxp(wa[0], wb[0])

  // a x bdot + adot x b = velocity part of result.
  const axbd = pxp(wa[0], wb[1])
  const adxb = pxp(wa[1], wb[0])
  const axb1 = ppp(axbd, adxb)

  return [axb0, axb1]
}
