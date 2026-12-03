// Translated from ERFA 2.0.1 eraEqec06 (eqec06.c); see LICENSE.
import { anp } from './anp.ts'
import { anpm } from './anpm.ts'
import { c2s } from './c2s.ts'
import { ecm06 } from './ecm06.ts'
import { rxp } from './rxp.ts'
import { s2c } from './s2c.ts'

/**
 * Transformation from ICRS equatorial coordinates to ecliptic coordinates (mean equinox and
 * ecliptic of date) using IAU 2006 precession model.
 *
 * Notes:
 * 1. The TT date date1+date2 is a Julian Date, apportioned in any convenient way between
 *    the two arguments. For example, JD(TT)=2450123.7 could be given as (2450123.7, 0.0),
 *    the JD method; (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD
 *    method; or (2450123.5, 0.2), the date and time method. The J2000 method is best matched
 *    to the way the argument is handled internally and will deliver the optimum resolution.
 * 2. No assumptions are made about whether the coordinates represent starlight and embody
 *    astrometric effects such as parallax or aberration.
 * 3. The transformation is approximately that from mean J2000.0 right ascension and
 *    declination to ecliptic longitude and latitude (mean equinox and ecliptic of date),
 *    with only frame bias (always less than 25 mas) to disturb this classical picture.
 *
 * @param date1 TT as a 2-part Julian date (Note 1)
 * @param date2 TT as a 2-part Julian date (Note 1)
 * @param dr ICRS right ascension (radians)
 * @param dd ICRS declination (radians)
 * @returns [dl, db]: ecliptic longitude and latitude (radians)
 */
export function eqec06(
  date1: number,
  date2: number,
  dr: number,
  dd: number,
): [dl: number, db: number] {
  // Spherical to Cartesian.
  const v1 = s2c(dr, dd)

  // Rotation matrix, ICRS equatorial to ecliptic.
  const rm = ecm06(date1, date2)

  // The transformation from ICRS to ecliptic.
  const v2 = rxp(rm, v1)

  // Cartesian to spherical.
  const [a, b] = c2s(v2)

  // Express in conventional ranges.
  const dl = anp(a)
  const db = anpm(b)

  return [dl, db]
}
