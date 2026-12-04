// Translated from ERFA 2.0.1 eraPmsafe (pmsafe.c); see LICENSE.
import { seps } from './seps.ts'
import { starpm } from './starpm.ts'

/**
 * Star proper motion: update star catalog data for space motion, with special handling to
 * handle the zero parallax case.
 *
 * Notes:
 * 1. The starting and ending TDB dates ep1a+ep1b and ep2a+ep2b are Julian Dates, apportioned
 *    in any convenient way between the two parts (A and B). For example, JD(TDB)=2450123.7
 *    could be given as (2450123.7, 0.0), the JD method; (2451545.0, -1421.3), the J2000
 *    method; (2400000.5, 50123.2), the MJD method; or (2450123.5, 0.2), the date and time
 *    method. The J2000 method is best matched to the way the argument is handled internally
 *    and will deliver the optimum resolution.
 * 2. In accordance with normal star-catalog conventions, the object's right ascension and
 *    declination are freed from the effects of secular aberration. The frame, which is
 *    aligned to the catalog equator and equinox, is Lorentzian and centered on the SSB.
 *
 *    The proper motions are the rate of change of the right ascension and declination at
 *    the catalog epoch and are in radians per TDB Julian year.
 *
 *    The parallax and radial velocity are in the same frame.
 * 3. Care is needed with units. The star coordinates are in radians and the proper motions
 *    in radians per Julian year, but the parallax is in arcseconds.
 * 4. The RA proper motion is in terms of coordinate angle, not true angle. If the catalog
 *    uses arcseconds for both RA and Dec proper motions, the RA proper motion will need to
 *    be divided by cos(Dec) before use.
 * 5. Straight-line motion at constant speed, in the inertial frame, is assumed.
 * 6. An extremely small (or zero or negative) parallax is overridden to ensure that the
 *    object is at a finite but very large distance, but not so large that the proper motion
 *    is equivalent to a large but safe speed (about 0.1c using the chosen constant). A
 *    warning status of 1 is added to the status if this action has been taken.
 *
 *    The parallax used is at least F = 326 times the proper motion in one year (radians),
 *    which caps the transverse speed at about 1% of c (as the constant's comment says; the
 *    note's 0.1c is ERFA's own wording), and at least PXMIN = 5e-7 arcsec.
 * 7. If the space velocity is a significant fraction of c (see the constant VMAX in the
 *    function starpv), it is arbitrarily set to zero. When this action occurs, 2 is added
 *    to the status.
 * 8. The relativistic adjustment carried out in the starpv function involves an iterative
 *    calculation. If the process fails to converge within a set number of iterations, 4 is
 *    added to the status.
 * 9. Where the status is -1, the outputs C leaves unset are NaN (see starpm).
 *
 * @param ra1 right ascension (radians), before
 * @param dec1 declination (radians), before
 * @param pmr1 RA proper motion (radians/year), before
 * @param pmd1 Dec proper motion (radians/year), before
 * @param px1 parallax (arcseconds), before
 * @param rv1 radial velocity (km/s, +ve = receding), before
 * @param ep1a "before" epoch, part A (Note 1)
 * @param ep1b "before" epoch, part B (Note 1)
 * @param ep2a "after" epoch, part A (Note 1)
 * @param ep2b "after" epoch, part B (Note 1)
 * @returns [ra2, dec2, pmr2, pmd2, px2, rv2, status]: right ascension (radians), declination
 *   (radians), RA proper motion (radians/year), Dec proper motion (radians/year), parallax
 *   (arcseconds) and radial velocity (km/s, +ve = receding), after; and status: -1 = system
 *   error (should not occur), 0 = no warnings or errors, 1 = distance overridden (Note 6),
 *   2 = excessive velocity (Note 7), 4 = solution didn't converge (Note 8), else = binary
 *   logical OR of the above warnings
 */
export function pmsafe(
  ra1: number,
  dec1: number,
  pmr1: number,
  pmd1: number,
  px1: number,
  rv1: number,
  ep1a: number,
  ep1b: number,
  ep2a: number,
  ep2b: number,
): [ra2: number, dec2: number, pmr2: number, pmd2: number, px2: number, rv2: number, status: number] {
  // Minimum allowed parallax (arcsec)
  const PXMIN = 5e-7

  // Factor giving maximum allowed transverse speed of about 1% c
  const F = 326.0

  let ra2: number, dec2: number, pmr2: number, pmd2: number, px2: number, rv2: number
  let j: number

  // Proper motion in one year (radians).
  let pm = seps(ra1, dec1, ra1 + pmr1, dec1 + pmd1)

  // Override the parallax to reduce the chances of a warning status.
  let jpx = 0
  let px1a = px1
  pm *= F
  if (px1a < pm) {
    jpx = 1
    px1a = pm
  }
  if (px1a < PXMIN) {
    jpx = 1
    px1a = PXMIN
  }

  // Carry out the transformation using the modified parallax.
  ;[ra2, dec2, pmr2, pmd2, px2, rv2, j] = starpm(
    ra1, dec1, pmr1, pmd1, px1a, rv1,
    ep1a, ep1b, ep2a, ep2b,
  )

  // Revise and return the status.
  if (!(j % 2)) j += jpx
  return [ra2, dec2, pmr2, pmd2, px2, rv2, j]
}
