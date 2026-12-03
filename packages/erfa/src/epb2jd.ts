// Translated from ERFA 2.0.1 eraEpb2jd (epb2jd.c); see LICENSE.
import { DJM0, DTY } from './constants.ts'

/**
 * Besselian Epoch to Julian Date.
 *
 * Note: The Julian Date is returned in two pieces, in the usual ERFA manner, which is
 * designed to preserve time resolution. The Julian Date is available as a single number by
 * adding djm0 and djm.
 *
 * Reference: Lieske, J.H., 1979, Astron.Astrophys. 73, 282.
 *
 * @param epb Besselian Epoch (e.g. 1957.3)
 * @returns [djm0, djm]: MJD zero-point (always 2400000.5) and Modified Julian Date
 */
export function epb2jd(epb: number): [djm0: number, djm: number] {
  const djm0 = DJM0
  const djm = 15019.81352 + (epb - 1900.0) * DTY

  return [djm0, djm]
}
