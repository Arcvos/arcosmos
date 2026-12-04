// Translated from ERFA 2.0.1 eraStarpv (starpv.c); see LICENSE.
import { DAU, DAYSEC, DC, DJY, DR2AS } from './constants.ts'
import type { PV, Vec3 } from './internal.ts'
import { pdp } from './pdp.ts'
import { pm } from './pm.ts'
import { pmp } from './pmp.ts'
import { pn } from './pn.ts'
import { ppp } from './ppp.ts'
import { s2pv } from './s2pv.ts'
import { sxp } from './sxp.ts'
import { zp } from './zp.ts'

/**
 * Convert star catalog coordinates to position+velocity vector.
 *
 * Notes:
 * 1. The star data accepted by this function are "observables" for an imaginary observer at
 *    the solar-system barycenter. Proper motion and radial velocity are, strictly, in terms
 *    of barycentric coordinate time, TCB. For most practical applications, it is permissible
 *    to neglect the distinction between TCB and ordinary "proper" time on Earth (TT/TAI). The
 *    result will, as a rule, be limited by the intrinsic accuracy of the proper-motion and
 *    radial-velocity data; moreover, the pv-vector is likely to be merely an intermediate
 *    result, so that a change of time unit would cancel out overall.
 *
 *    In accordance with normal star-catalog conventions, the object's right ascension and
 *    declination are freed from the effects of secular aberration. The frame, which is
 *    aligned to the catalog equator and equinox, is Lorentzian and centered on the SSB.
 * 2. The resulting position and velocity pv-vector is with respect to the same frame and,
 *    like the catalog coordinates, is freed from the effects of secular aberration. Should
 *    the "coordinate direction", where the object was located at the catalog epoch, be
 *    required, it may be obtained by calculating the magnitude of the position vector
 *    pv[0] dividing by the speed of light in au/day to give the light-time, and then
 *    multiplying the space velocity pv[1] by this light-time and adding the result to
 *    pv[0].
 *
 *    Summarizing, the pv-vector returned is for most stars almost identical to the result
 *    of applying the standard geometrical "space motion" transformation. The differences,
 *    which are the subject of the Stumpff paper referenced below, are: (i) in stars with
 *    significant radial velocity and proper motion, the constantly changing light-time
 *    distorts the apparent proper motion (a classical, not a relativistic, effect); (ii) the
 *    transformation complies with special relativity.
 * 3. Care is needed with units. The star coordinates are in radians and the proper motions
 *    in radians per Julian year, but the parallax is in arcseconds; the radial velocity is
 *    in km/s, but the pv-vector result is in au and au/day.
 * 4. The RA proper motion is in terms of coordinate angle, not true angle. If the catalog
 *    uses arcseconds for both RA and Dec proper motions, the RA proper motion will need to
 *    be divided by cos(Dec) before use.
 * 5. Straight-line motion at constant speed, in the inertial frame, is assumed.
 * 6. An extremely small (or zero or negative) parallax is interpreted to mean that the
 *    object is on the "celestial sphere", the radius of which is an arbitrary (large) value
 *    (see the constant PXMIN: 1e-7 arcsec, about 2.06e12 au). When the distance is
 *    overridden in this way, the status, initially zero, has 1 added to it.
 * 7. If the space velocity is a significant fraction of c (see the constant VMAX: half the
 *    speed of light), it is arbitrarily set to zero. When this action occurs, 2 is added to
 *    the status.
 * 8. The relativistic adjustment involves an iterative calculation. If the process fails to
 *    converge within a set number (IMAX: 100) of iterations, 4 is added to the status.
 * 9. The inverse transformation is performed by the function pvstar.
 *
 * Reference: Stumpff, P., 1985, Astron.Astrophys. 144, 232-240.
 *
 * @param ra right ascension (radians)
 * @param dec declination (radians)
 * @param pmr RA proper motion (radians/year)
 * @param pmd Dec proper motion (radians/year)
 * @param px parallax (arcseconds)
 * @param rv radial velocity (km/s, positive = receding)
 * @returns [pv, status]: pv-vector (au, au/day), and status: 0 = no warnings, 1 = distance
 *   overridden (Note 6), 2 = excessive speed (Note 7), 4 = solution didn't converge
 *   (Note 8), else = binary logical OR of the above
 */
export function starpv(
  ra: number,
  dec: number,
  pmr: number,
  pmd: number,
  px: number,
  rv: number,
): [pv: PV, status: number] {
  // Smallest allowed parallax
  const PXMIN = 1e-7

  // Largest allowed speed (fraction of c)
  const VMAX = 0.5

  // Maximum number of iterations for relativistic solution
  const IMAX = 100

  let i: number, iwarn: number
  let w: number, pv: PV, pu: Vec3, dd: number, ddel: number
  let d = 0.0, del = 0.0 // to prevent
  let odd = 0.0, oddel = 0.0 // compiler
  let od = 0.0, odel = 0.0 // warnings

  // Distance (au).
  if (px >= PXMIN) {
    w = px
    iwarn = 0
  } else {
    w = PXMIN
    iwarn = 1
  }
  const r = DR2AS / w

  // Radial speed (au/day).
  const rd = DAYSEC * rv * 1e3 / DAU

  // Proper motion (radian/day).
  const rad = pmr / DJY
  const decd = pmd / DJY

  // To pv-vector (au,au/day).
  pv = s2pv(ra, dec, r, rad, decd, rd)

  // If excessive velocity, arbitrarily set it to zero.
  const v = pm(pv[1])
  if (v / DC > VMAX) {
    pv = [pv[0], zp()]
    iwarn += 2
  }

  // Isolate the radial component of the velocity (au/day).
  ;[w, pu] = pn(pv[0])
  const vsr = pdp(pu, pv[1])
  const usr = sxp(vsr, pu)

  // Isolate the transverse component of the velocity (au/day).
  const ust = pmp(pv[1], usr)
  const vst = pm(ust)

  // Special-relativity dimensionless parameters.
  const betsr = vsr / DC
  const betst = vst / DC

  // Determine the observed-to-inertial correction terms.
  let bett = betst
  let betr = betsr
  for (i = 0; i < IMAX; i++) {
    d = 1.0 + betr
    w = betr * betr + bett * bett
    del = -w / (Math.sqrt(1.0 - w) + 1.0)
    betr = d * betsr + del
    bett = d * betst
    if (i > 0) {
      dd = Math.abs(d - od)
      ddel = Math.abs(del - odel)
      if (i > 1 && dd >= odd && ddel >= oddel) break
      odd = dd
      oddel = ddel
    }
    od = d
    odel = del
  }
  if (i >= IMAX) iwarn += 4

  // Scale observed tangential velocity vector into inertial (au/d).
  const ut = sxp(d, ust)

  // Compute inertial radial velocity vector (au/d).
  const ur = sxp(DC * (d * betsr + del), pu)

  // Combine the two to obtain the inertial space velocity vector.
  pv = [pv[0], ppp(ur, ut)]

  // Return the status.
  return [pv, iwarn]
}
