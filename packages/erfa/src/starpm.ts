// Translated from ERFA 2.0.1 eraStarpm (starpm.c); see LICENSE.
import { DC } from './constants.ts'
import { pdp } from './pdp.ts'
import { pm } from './pm.ts'
import { pvstar } from './pvstar.ts'
import { pvu } from './pvu.ts'
import { starpv } from './starpv.ts'

/**
 * Star proper motion: update star catalog data for space motion.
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
 * 6. An extremely small (or zero or negative) parallax is interpreted to mean that the
 *    object is on the "celestial sphere", the radius of which is an arbitrary (large) value
 *    (see the starpv function for the value used). When the distance is overridden in this
 *    way, the status, initially zero, has 1 added to it.
 * 7. If the space velocity is a significant fraction of c (see the constant VMAX in the
 *    function starpv), it is arbitrarily set to zero. When this action occurs, 2 is added
 *    to the status.
 * 8. The relativistic adjustment carried out in the starpv function involves an iterative
 *    calculation. If the process fails to converge within a set number of iterations, 4 is
 *    added to the status.
 * 9. Where the status is -1, C leaves the outputs unset (or, when pvstar fails, those it
 *    leaves unset), and they are NaN.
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
export function starpm(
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
  // RA,Dec etc. at the "before" epoch to space motion pv-vector.
  const [pv1, j1] = starpv(ra1, dec1, pmr1, pmd1, px1, rv1)

  // Light time when observed (days).
  const tl1 = pm(pv1[0]) / DC

  // Time interval, "before" to "after" (days).
  const dt = (ep2a - ep1a) + (ep2b - ep1b)

  // Move star along track from the "before" observed position to the "after" geometric
  // position.
  const pv = pvu(dt + tl1, pv1)

  // From this geometric position, deduce the observed light time (days) at the "after"
  // epoch (with theoretically unneccessary error check).
  const r2 = pdp(pv[0], pv[0])
  const rdv = pdp(pv[0], pv[1])
  const v2 = pdp(pv[1], pv[1])
  const c2mv2 = DC * DC - v2
  if (c2mv2 <= 0.0) return [NaN, NaN, NaN, NaN, NaN, NaN, -1]
  const tl2 = (-rdv + Math.sqrt(rdv * rdv + c2mv2 * r2)) / c2mv2

  // Move the position along track from the observed place at the "before" epoch to the
  // observed place at the "after" epoch.
  const pv2 = pvu(dt + (tl1 - tl2), pv1)

  // Space motion pv-vector to RA,Dec etc. at the "after" epoch.
  const [ra2, dec2, pmr2, pmd2, px2, rv2, j2] = pvstar(pv2)

  // Final status.
  const j = j2 === 0 ? j1 : -1

  return [ra2, dec2, pmr2, pmd2, px2, rv2, j]
}
