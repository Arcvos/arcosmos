// Translated from ERFA 2.0.1 eraEcm06 (ecm06.c); see LICENSE.
import type { Mat3 } from './internal.ts'
import { ir } from './ir.ts'
import { obl06 } from './obl06.ts'
import { pmat06 } from './pmat06.ts'
import { rx } from './rx.ts'
import { rxr } from './rxr.ts'

/**
 * ICRS equatorial to ecliptic rotation matrix, IAU 2006.
 *
 * Notes:
 * 1. The TT date date1+date2 is a Julian Date, apportioned in any convenient way between
 *    the two arguments. For example, JD(TT)=2450123.7 could be given as (2450123.7, 0.0),
 *    the JD method; (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD
 *    method; or (2450123.5, 0.2), the date and time method. The J2000 method is best matched
 *    to the way the argument is handled internally and will deliver the optimum resolution.
 * 2. The matrix is in the sense
 *
 *       E_ep = rm x P_ICRS,
 *
 *    where P_ICRS is a vector with respect to ICRS right ascension and declination axes and
 *    E_ep is the same vector with respect to the (inertial) ecliptic and equinox of date.
 *
 *    P_ICRS is a free vector, merely a direction, typically of unit magnitude, and not bound
 *    to any particular spatial origin, such as the Earth, Sun or SSB. No assumptions are
 *    made about whether it represents starlight and embodies astrometric effects such as
 *    parallax or aberration. The transformation is approximately that between mean J2000.0
 *    right ascension and declination and ecliptic longitude and latitude, with only frame
 *    bias (always less than 25 mas) to disturb this classical picture.
 *
 * @param date1 TT as a 2-part Julian date (Note 1)
 * @param date2 TT as a 2-part Julian date (Note 1)
 * @returns rm: ICRS to ecliptic rotation matrix
 */
export function ecm06(date1: number, date2: number): Mat3 {
  // Obliquity, IAU 2006.
  const ob = obl06(date1, date2)

  // Precession-bias matrix, IAU 2006.
  const bp = pmat06(date1, date2)

  // Equatorial of date to ecliptic matrix.
  let e = ir()
  e = rx(ob, e)

  // ICRS to ecliptic coordinates rotation matrix, IAU 2006.
  const rm = rxr(e, bp)

  return rm
}
