// Translated from ERFA 2.0.1 eraEra00 (era00.c); see LICENSE.
import { anp } from './anp.ts'
import { D2PI, DJ00 } from './constants.ts'
import { fmod } from './internal.ts'

/**
 * Earth rotation angle (IAU 2000 model).
 *
 * Notes:
 * 1. The UT1 date dj1+dj2 is a Julian Date, apportioned in any convenient way between the
 *    arguments dj1 and dj2. For example, JD(UT1)=2450123.7 could be given as (2450123.7,
 *    0.0), the JD method; (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the
 *    MJD method; or (2450123.5, 0.2), the date and time method. The JD method is the most
 *    natural and convenient to use in cases where the loss of several decimal digits of
 *    resolution is acceptable. The J2000 and MJD methods are good compromises between
 *    resolution and convenience. The date & time method is best matched to the algorithm
 *    used: maximum precision is delivered when the dj1 argument is for 0hrs UT1 on the day
 *    in question and the dj2 argument lies in the range 0 to 1, or vice versa.
 * 2. The algorithm is adapted from Expression 22 of Capitaine et al. 2000. The time argument
 *    has been expressed in days directly, and, to retain precision, integer contributions
 *    have been eliminated. The same formulation is given in IERS Conventions (2003), Chap.
 *    5, Eq. 14.
 *
 * References:
 * - Capitaine N., Guinot B. and McCarthy D.D, 2000, Astron. Astrophys., 355, 398-405.
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 *
 * @param dj1 UT1 as a 2-part Julian Date (see note)
 * @param dj2 UT1 as a 2-part Julian Date (see note)
 * @returns Earth rotation angle (radians), range 0-2pi
 */
export function era00(dj1: number, dj2: number): number {
  let d1: number, d2: number

  // Days since fundamental epoch.
  if (dj1 < dj2) {
    d1 = dj1
    d2 = dj2
  } else {
    d1 = dj2
    d2 = dj1
  }
  const t = d1 + (d2 - DJ00)

  // Fractional part of T (days).
  const f = fmod(d1, 1.0) + fmod(d2, 1.0)

  // Earth rotation angle at this UT1.
  const theta = anp(D2PI * (f + 0.7790572732640
                            + 0.00273781191135448 * t))

  return theta
}
