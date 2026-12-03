// Translated from ERFA 2.0.1 eraBp06 (bp06.c); see LICENSE.
import { DJM0, DJM00 } from './constants.ts'
import { cr } from './cr.ts'
import { fw2m } from './fw2m.ts'
import type { Mat3 } from './internal.ts'
import { pfw06 } from './pfw06.ts'
import { pmat06 } from './pmat06.ts'
import { rxr } from './rxr.ts'
import { tr } from './tr.ts'

/**
 * Frame bias and precession, IAU 2006.
 *
 * Notes:
 * 1. The TT date date1+date2 is a Julian Date, apportioned in any convenient way between
 *    the two arguments. For example, JD(TT)=2450123.7 could be given as (2450123.7, 0.0),
 *    the JD method; (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD
 *    method; or (2450123.5, 0.2), the date and time method. The J2000 method is best matched
 *    to the way the argument is handled internally and will deliver the optimum resolution.
 * 2. The matrix rb transforms vectors from GCRS to mean J2000.0 by applying frame bias.
 * 3. The matrix rp transforms vectors from mean J2000.0 to mean of date by applying
 *    precession.
 * 4. The matrix rbp transforms vectors from GCRS to mean of date by applying frame bias then
 *    precession. It is the product rp x rb.
 *
 * References:
 * - Capitaine, N. & Wallace, P.T., 2006, Astron.Astrophys. 450, 855
 * - Wallace, P.T. & Capitaine, N., 2006, Astron.Astrophys. 459, 981
 *
 * @param date1 TT as a 2-part Julian Date (Note 1)
 * @param date2 TT as a 2-part Julian Date (Note 1)
 * @returns [rb, rp, rbp]: frame bias matrix (Note 2), precession matrix (Note 3) and
 *   bias-precession matrix (Note 4)
 */
export function bp06(date1: number, date2: number): [rb: Mat3, rp: Mat3, rbp: Mat3] {
  // B matrix.
  const [gamb, phib, psib, epsa] = pfw06(DJM0, DJM00)
  const rb = fw2m(gamb, phib, psib, epsa)

  // PxB matrix (temporary).
  const rbpw = pmat06(date1, date2)

  // P matrix.
  const rbt = tr(rb)
  const rp = rxr(rbpw, rbt)

  // PxB matrix.
  const rbp = cr(rbpw)

  return [rb, rp, rbp]
}
