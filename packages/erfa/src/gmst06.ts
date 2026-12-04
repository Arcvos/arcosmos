// Translated from ERFA 2.0.1 eraGmst06 (gmst06.c); see LICENSE.
import { anp } from './anp.ts'
import { DAS2R, DJ00, DJC } from './constants.ts'
import { era00 } from './era00.ts'

/**
 * Greenwich mean sidereal time (consistent with IAU 2006 precession).
 *
 * Notes:
 * 1. The UT1 and TT dates uta+utb and tta+ttb respectively, are both Julian Dates,
 *    apportioned in any convenient way between the argument pairs. For example, JD=2450123.7
 *    could be given as (2450123.7, 0.0), the JD method; (2451545.0, -1421.3), the J2000
 *    method; (2400000.5, 50123.2), the MJD method; or (2450123.5, 0.2), the date and time
 *    method. The JD method is the most natural and convenient to use in cases where the loss
 *    of several decimal digits of resolution is acceptable (in the case of UT; the TT is not
 *    at all critical in this respect). The J2000 and MJD methods are good compromises
 *    between resolution and convenience. For UT, the date & time method is best matched to
 *    the algorithm that is used by the Earth rotation angle function, called internally:
 *    maximum precision is delivered when the uta argument is for 0hrs UT1 on the day in
 *    question and the utb argument lies in the range 0 to 1, or vice versa.
 * 2. Both UT1 and TT are required, UT1 to predict the Earth rotation and TT to predict the
 *    effects of precession. If UT1 is used for both purposes, errors of order 100
 *    microarcseconds result.
 * 3. This GMST is compatible with the IAU 2006 precession and must not be used with other
 *    precession models.
 * 4. The result is returned in the range 0 to 2pi.
 *
 * Reference: Capitaine, N., Wallace, P.T. & Chapront, J., 2005, Astron.Astrophys. 432, 355
 *
 * @param uta UT1 as a 2-part Julian Date (Notes 1, 2)
 * @param utb UT1 as a 2-part Julian Date (Notes 1, 2)
 * @param tta TT as a 2-part Julian Date (Notes 1, 2)
 * @param ttb TT as a 2-part Julian Date (Notes 1, 2)
 * @returns Greenwich mean sidereal time (radians)
 */
export function gmst06(uta: number, utb: number, tta: number, ttb: number): number {
  // TT Julian centuries since J2000.0.
  const t = ((tta - DJ00) + ttb) / DJC

  // Greenwich mean sidereal time, IAU 2006.
  const gmst = anp(era00(uta, utb) +
                  (    0.014506     +
                  (  4612.156534    +
                  (     1.3915817   +
                  (    -0.00000044  +
                  (    -0.000029956 +
                  (    -0.0000000368 )
          * t) * t) * t) * t) * t) * DAS2R)

  return gmst
}
