// Translated from ERFA 2.0.1 eraObl06 (obl06.c); see LICENSE.
import { DAS2R, DJ00, DJC } from './constants.ts'

/**
 * Mean obliquity of the ecliptic, IAU 2006 precession model.
 *
 * Notes:
 * 1. The TT date date1+date2 is a Julian Date, apportioned in any convenient way between
 *    the two arguments. For example, JD(TT)=2450123.7 could be given as (2450123.7, 0.0),
 *    the JD method; (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD
 *    method; or (2450123.5, 0.2), the date and time method. The J2000 method is best matched
 *    to the way the argument is handled internally and will deliver the optimum resolution.
 * 2. The result is the angle between the ecliptic and mean equator of date date1+date2.
 *
 * Reference: Hilton, J. et al., 2006, Celest.Mech.Dyn.Astron. 94, 351
 *
 * @param date1 TT as a 2-part Julian Date (Note 1)
 * @param date2 TT as a 2-part Julian Date (Note 1)
 * @returns obliquity of the ecliptic (radians, Note 2)
 */
export function obl06(date1: number, date2: number): number {
  // Interval between fundamental date J2000.0 and given date (JC).
  const t = ((date1 - DJ00) + date2) / DJC

  // Mean obliquity.
  const eps0 = (84381.406     +
               (-46.836769    +
               ( -0.0001831   +
               (  0.00200340  +
               ( -0.000000576 +
               ( -0.0000000434) * t) * t) * t) * t) * t) * DAS2R

  return eps0
}
