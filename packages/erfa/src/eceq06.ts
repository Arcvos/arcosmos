// Translated from ERFA 2.0.1 eraEceq06 (eceq06.c); see LICENSE.
import { anp } from './anp.ts'
import { anpm } from './anpm.ts'
import { c2s } from './c2s.ts'
import { ecm06 } from './ecm06.ts'
import { s2c } from './s2c.ts'
import { trxp } from './trxp.ts'

/**
 * Transformation from ecliptic coordinates (mean equinox and ecliptic of date) to ICRS
 * RA,Dec, using the IAU 2006 precession model.
 *
 * Notes:
 * 1. The TT date date1+date2 is a Julian Date, apportioned in any convenient way between
 *    the two arguments. For example, JD(TT)=2450123.7 could be given as (2450123.7, 0.0),
 *    the JD method; (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD
 *    method; or (2450123.5, 0.2), the date and time method. The J2000 method is best matched
 *    to the way the argument is handled internally and will deliver the optimum resolution.
 * 2. No assumptions are made about whether the coordinates represent starlight and embody
 *    astrometric effects such as parallax or aberration.
 * 3. The transformation is approximately that from ecliptic longitude and latitude (mean
 *    equinox and ecliptic of date) to mean J2000.0 right ascension and declination, with
 *    only frame bias (always less than 25 mas) to disturb this classical picture.
 *
 * @param date1 TT as a 2-part Julian date (Note 1)
 * @param date2 TT as a 2-part Julian date (Note 1)
 * @param dl ecliptic longitude (radians)
 * @param db ecliptic latitude (radians)
 * @returns [dr, dd]: ICRS right ascension and declination (radians)
 */
export function eceq06(
  date1: number,
  date2: number,
  dl: number,
  db: number,
): [dr: number, dd: number] {
  // Spherical to Cartesian.
  const v1 = s2c(dl, db)

  // Rotation matrix, ICRS equatorial to ecliptic.
  const rm = ecm06(date1, date2)

  // The transformation from ecliptic to ICRS.
  const v2 = trxp(rm, v1)

  // Cartesian to spherical.
  const [a, b] = c2s(v2)

  // Express in conventional ranges.
  const dr = anp(a)
  const dd = anpm(b)

  return [dr, dd]
}
