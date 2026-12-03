// Translated from ERFA 2.0.1 eraPmat06 (pmat06.c); see LICENSE.
import { fw2m } from './fw2m.ts'
import type { Mat3 } from './internal.ts'
import { pfw06 } from './pfw06.ts'

/**
 * Precession matrix (including frame bias) from GCRS to a specified date, IAU 2006 model.
 *
 * Notes:
 * 1. The TT date date1+date2 is a Julian Date, apportioned in any convenient way between
 *    the two arguments. For example, JD(TT)=2450123.7 could be given as (2450123.7, 0.0),
 *    the JD method; (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD
 *    method; or (2450123.5, 0.2), the date and time method. The J2000 method is best matched
 *    to the way the argument is handled internally and will deliver the optimum resolution.
 * 2. The matrix operates in the sense V(date) = rbp * V(GCRS), where the p-vector V(GCRS) is
 *    with respect to the Geocentric Celestial Reference System (IAU, 2000) and the p-vector
 *    V(date) is with respect to the mean equatorial triad of the given date.
 *
 * References:
 * - Capitaine, N. & Wallace, P.T., 2006, Astron.Astrophys. 450, 855
 * - IAU: Trans. International Astronomical Union, Vol. XXIVB; Proc. 24th General Assembly,
 *   Manchester, UK. Resolutions B1.3, B1.6. (2000)
 * - Wallace, P.T. & Capitaine, N., 2006, Astron.Astrophys. 459, 981
 *
 * @param date1 TT as a 2-part Julian Date (Note 1)
 * @param date2 TT as a 2-part Julian Date (Note 1)
 * @returns rbp: bias-precession matrix (Note 2)
 */
export function pmat06(date1: number, date2: number): Mat3 {
  // Bias-precession Fukushima-Williams angles.
  const [gamb, phib, psib, epsa] = pfw06(date1, date2)

  // Form the matrix.
  const rbp = fw2m(gamb, phib, psib, epsa)

  return rbp
}
