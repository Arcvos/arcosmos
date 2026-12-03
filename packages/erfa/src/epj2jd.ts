// Translated from ERFA 2.0.1 eraEpj2jd (epj2jd.c); see LICENSE.
import { DJM0, DJM00 } from './constants.ts'

/**
 * Julian Epoch to Julian Date.
 *
 * Note: The Julian Date is returned in two pieces, in the usual ERFA manner, which is
 * designed to preserve time resolution. The Julian Date is available as a single number by
 * adding djm0 and djm.
 *
 * Reference: Lieske, J.H., 1979, Astron.Astrophys. 73, 282.
 *
 * @param epj Julian Epoch (e.g. 1996.8)
 * @returns [djm0, djm]: MJD zero-point (always 2400000.5) and Modified Julian Date
 */
export function epj2jd(epj: number): [djm0: number, djm: number] {
  const djm0 = DJM0
  const djm = DJM00 + (epj - 2000.0) * 365.25

  return [djm0, djm]
}
