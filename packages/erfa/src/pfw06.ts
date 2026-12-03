// Translated from ERFA 2.0.1 eraPfw06 (pfw06.c); see LICENSE.
import { DAS2R, DJ00, DJC } from './constants.ts'
import { obl06 } from './obl06.ts'

/**
 * Precession angles, IAU 2006 (Fukushima-Williams 4-angle formulation).
 *
 * Notes:
 * 1. The TT date date1+date2 is a Julian Date, apportioned in any convenient way between
 *    the two arguments. For example, JD(TT)=2450123.7 could be given as (2450123.7, 0.0),
 *    the JD method; (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD
 *    method; or (2450123.5, 0.2), the date and time method. The J2000 method is best matched
 *    to the way the argument is handled internally and will deliver the optimum resolution.
 * 2. Naming the following points:
 *
 *          e = J2000.0 ecliptic pole,
 *          p = GCRS pole,
 *          E = mean ecliptic pole of date,
 *    and   P = mean pole of date,
 *
 *    the four Fukushima-Williams angles are as follows:
 *
 *       gamb = gamma_bar = epE
 *       phib = phi_bar = pE
 *       psib = psi_bar = pEP
 *       epsa = epsilon_A = EP
 *
 * 3. The matrix representing the combined effects of frame bias and precession is:
 *
 *       PxB = R_1(-epsa).R_3(-psib).R_1(phib).R_3(gamb)
 *
 * 4. The matrix representing the combined effects of frame bias, precession and nutation
 *    is simply:
 *
 *       NxPxB = R_1(-epsa-dE).R_3(-psib-dP).R_1(phib).R_3(gamb)
 *
 *    where dP and dE are the nutation components with respect to the ecliptic of date.
 *
 * Reference: Hilton, J. et al., 2006, Celest.Mech.Dyn.Astron. 94, 351
 *
 * @param date1 TT as a 2-part Julian Date (Note 1)
 * @param date2 TT as a 2-part Julian Date (Note 1)
 * @returns [gamb, phib, psib, epsa]: F-W angles gamma_bar, phi_bar, psi_bar and epsilon_A
 *   (radians)
 */
export function pfw06(
  date1: number,
  date2: number,
): [gamb: number, phib: number, psib: number, epsa: number] {
  // Interval between fundamental date J2000.0 and given date (JC).
  const t = ((date1 - DJ00) + date2) / DJC

  // P03 bias+precession angles.
  const gamb = (    -0.052928     +
               (    10.556378     +
               (     0.4932044    +
               (    -0.00031238   +
               (    -0.000002788  +
               (     0.0000000260 )
               * t) * t) * t) * t) * t) * DAS2R
  const phib = ( 84381.412819     +
               (   -46.811016     +
               (     0.0511268    +
               (     0.00053289   +
               (    -0.000000440  +
               (    -0.0000000176 )
               * t) * t) * t) * t) * t) * DAS2R
  const psib = (    -0.041775     +
               (  5038.481484     +
               (     1.5584175    +
               (    -0.00018522   +
               (    -0.000026452  +
               (    -0.0000000148 )
               * t) * t) * t) * t) * t) * DAS2R
  const epsa = obl06(date1, date2)

  return [gamb, phib, psib, epsa]
}
