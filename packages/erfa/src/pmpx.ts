// Translated from ERFA 2.0.1 eraPmpx (pmpx.c); see LICENSE.
import { AULT, DAS2R, DAU, DAYSEC, DJM, DJY } from './constants.ts'
import type { Vec3 } from './internal.ts'
import { pdp } from './pdp.ts'
import { pn } from './pn.ts'

/**
 * Proper motion and parallax.
 *
 * Notes:
 * 1. The proper motion in RA is dRA/dt rather than cos(Dec)*dRA/dt.
 * 2. The proper motion time interval is for when the starlight reaches the solar system
 *    barycenter.
 * 3. To avoid the need for iteration, the Roemer effect (i.e. the small annual modulation
 *    of the proper motion coming from the changing light time) is applied approximately,
 *    using the direction of the star at the catalog epoch.
 *
 * References:
 * - 1984 Astronomical Almanac, pp B39-B41.
 * - Urban, S. & Seidelmann, P. K. (eds), Explanatory Supplement to the Astronomical Almanac,
 *   3rd ed., University Science Books (2013), Section 7.2.
 *
 * @param rc ICRS RA at catalog epoch (radians)
 * @param dc ICRS Dec at catalog epoch (radians)
 * @param pr RA proper motion (radians/year, Note 1)
 * @param pd Dec proper motion (radians/year)
 * @param px parallax (arcsec)
 * @param rv radial velocity (km/s, +ve if receding)
 * @param pmt proper motion time interval (SSB, Julian years)
 * @param pob SSB to observer vector (au)
 * @returns pco: coordinate direction (BCRS unit vector)
 */
export function pmpx(
  rc: number,
  dc: number,
  pr: number,
  pd: number,
  px: number,
  rv: number,
  pmt: number,
  pob: Vec3,
): Vec3 {
  // Km/s to au/year
  const VF = DAYSEC * DJM / DAU

  // Light time for 1 au, Julian years
  const AULTY = AULT / DAYSEC / DJY

  // Spherical coordinates to unit vector (and useful functions).
  const sr = Math.sin(rc)
  const cr = Math.cos(rc)
  const sd = Math.sin(dc)
  const cd = Math.cos(dc)
  const x = cr * cd
  const y = sr * cd
  const z = sd
  const p: [number, number, number] = [x, y, z]

  // Proper motion time interval (y) including Roemer effect.
  const dt = pmt + pdp(p, pob) * AULTY

  // Space motion (radians per year).
  const pxr = px * DAS2R
  const w = VF * rv * pxr
  const pdz = pd * z
  const pm: Vec3 = [-pr * y - pdz * cr + w * x, pr * x - pdz * sr + w * y, pd * cd + w * z]

  // Coordinate direction of star (unit vector, BCRS).
  for (let i = 0; i < 3; i++) {
    p[i] = p[i]! + (dt * pm[i]! - pxr * pob[i]!)
  }
  const [, pco] = pn(p)

  return pco
}
