// Translated from ERFA 2.0.1 eraUtctai (utctai.c); see LICENSE.
import { cal2jd } from './cal2jd.ts'
import { DAYSEC } from './constants.ts'
import { dat } from './dat.ts'
import { jd2cal } from './jd2cal.ts'

/**
 * Time scale transformation: Coordinated Universal Time, UTC, to International Atomic Time,
 * TAI.
 *
 * Notes:
 * 1. utc1+utc2 is quasi Julian Date (see Note 2), apportioned in any convenient way between
 *    the two arguments, for example where utc1 is the Julian Day Number and utc2 is the
 *    fraction of a day.
 * 2. JD cannot unambiguously represent UTC during a leap second unless special measures are
 *    taken. The convention in the present function is that the JD day represents UTC days
 *    whether the length is 86399, 86400 or 86401 SI seconds. In the 1960-1972 era there
 *    were smaller jumps (in either direction) each time the linear UTC(TAI) expression was
 *    changed, and these "mini-leaps" are also included in the ERFA convention.
 * 3. The warning status "dubious year" flags UTCs that predate the introduction of the time
 *    scale or that are too far in the future to be trusted. See dat for further details.
 * 4. The function dtf2d converts from calendar date and time of day into 2-part Julian Date,
 *    and in the case of UTC implements the leap-second-ambiguity convention described above.
 * 5. The returned tai1,tai2 are such that their sum is the TAI Julian Date.
 * 6. Where the status is negative, tai1 and tai2 are NaN.
 *
 * References:
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 * - Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann (ed),
 *   University Science Books (1992)
 *
 * @param utc1 UTC as a 2-part quasi Julian Date (Notes 1-4)
 * @param utc2 UTC as a 2-part quasi Julian Date (Notes 1-4)
 * @returns [tai1, tai2, status]: TAI as a 2-part Julian Date (Note 5), and status: +1 =
 *   dubious year (Note 3), 0 = OK, -1 = unacceptable date
 */
export function utctai(utc1: number, utc2: number): [tai1: number, tai2: number, status: number] {
  let u1: number, u2: number, tai1: number, tai2: number
  let iy: number, im: number, id: number, j: number, iyt: number, imt: number, idt: number
  let fd: number, dat0: number, dat12: number, dat24: number

  // Put the two parts of the UTC into big-first order.
  const big1 = Math.abs(utc1) >= Math.abs(utc2)
  if (big1) {
    u1 = utc1
    u2 = utc2
  } else {
    u1 = utc2
    u2 = utc1
  }

  // Get TAI-UTC at 0h today.
  ;[iy, im, id, fd, j] = jd2cal(u1, u2)
  if (j) return [NaN, NaN, j]
  ;[dat0, j] = dat(iy, im, id, 0.0)
  if (j < 0) return [NaN, NaN, j]

  // Get TAI-UTC at 12h today (to detect drift).
  ;[dat12, j] = dat(iy, im, id, 0.5)
  if (j < 0) return [NaN, NaN, j]

  // Get TAI-UTC at 0h tomorrow (to detect jumps).
  ;[iyt, imt, idt, , j] = jd2cal(u1 + 1.5, u2 - fd)
  if (j) return [NaN, NaN, j]
  ;[dat24, j] = dat(iyt, imt, idt, 0.0)
  if (j < 0) return [NaN, NaN, j]

  // Separate TAI-UTC change into per-day (DLOD) and any jump (DLEAP).
  const dlod = 2.0 * (dat12 - dat0)
  const dleap = dat24 - (dat0 + dlod)

  // Remove any scaling applied to spread leap into preceding day.
  fd *= (DAYSEC + dleap) / DAYSEC

  // Scale from (pre-1972) UTC seconds to SI seconds.
  fd *= (DAYSEC + dlod) / DAYSEC

  // Today's calendar date to 2-part JD.
  const [z1, z2, jc] = cal2jd(iy, im, id)
  if (jc) return [NaN, NaN, -1]

  // Assemble the TAI result, preserving the UTC split and order.
  let a2 = z1 - u1
  a2 += z2
  a2 += fd + dat0 / DAYSEC
  if (big1) {
    tai1 = u1
    tai2 = a2
  } else {
    tai1 = a2
    tai2 = u1
  }

  // Status.
  return [tai1, tai2, j]
}
