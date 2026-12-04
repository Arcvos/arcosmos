// Translated from ERFA 2.0.1 eraUt1utc (ut1utc.c); see LICENSE.
import { cal2jd } from './cal2jd.ts'
import { DAYSEC } from './constants.ts'
import { dat } from './dat.ts'
import { jd2cal } from './jd2cal.ts'

/**
 * Time scale transformation: Universal Time, UT1, to Coordinated Universal Time, UTC.
 *
 * Notes:
 * 1. ut11+ut12 is Julian Date, apportioned in any convenient way between the two arguments,
 *    for example where ut11 is the Julian Day Number and ut12 is the fraction of a day. The
 *    returned utc1 and utc2 form an analogous pair, except that a special convention is
 *    used, to deal with the problem of leap seconds - see Note 3.
 * 2. Delta UT1 can be obtained from tabulations provided by the International Earth Rotation
 *    and Reference Systems Service. The value changes abruptly by 1s at a leap second;
 *    however, close to a leap second the algorithm used here is tolerant of the "wrong"
 *    choice of value being made.
 * 3. JD cannot unambiguously represent UTC during a leap second unless special measures are
 *    taken. The convention in the present function is that the returned quasi-JD utc1+utc2
 *    represents UTC days whether the length is 86399, 86400 or 86401 SI seconds.
 * 4. The function d2dtf can be used to transform the UTC quasi-JD into calendar date and
 *    clock time, including UTC leap second handling.
 * 5. The warning status "dubious year" flags UTCs that predate the introduction of the time
 *    scale or that are too far in the future to be trusted. See dat for further details.
 * 6. Where the status is negative, utc1 and utc2 are NaN.
 *
 * References:
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 * - Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann (ed),
 *   University Science Books (1992)
 *
 * @param ut11 UT1 as a 2-part Julian Date (Note 1)
 * @param ut12 UT1 as a 2-part Julian Date (Note 1)
 * @param dut1 Delta UT1: UT1-UTC in seconds (Note 2)
 * @returns [utc1, utc2, status]: UTC as a 2-part quasi Julian Date (Notes 3, 4), and status:
 *   +1 = dubious year (Note 5), 0 = OK, -1 = unacceptable date
 */
export function ut1utc(
  ut11: number,
  ut12: number,
  dut1: number,
): [utc1: number, utc2: number, status: number] {
  let iy: number, im: number, id: number, jc: number
  let u1: number, u2: number, d1: number, d2: number, fd: number, dats2: number
  let utc1: number, utc2: number
  let js = 0

  // UT1-UTC in seconds.
  let duts = dut1

  // Put the two parts of the UT1 into big-first order.
  const big1 = Math.abs(ut11) >= Math.abs(ut12)
  if (big1) {
    u1 = ut11
    u2 = ut12
  } else {
    u1 = ut12
    u2 = ut11
  }

  // See if the UT1 can possibly be in a leap-second day.
  d1 = u1
  let dats1 = 0
  for (let i = -1; i <= 3; i++) {
    d2 = u2 + i
    ;[iy, im, id, fd, jc] = jd2cal(d1, d2)
    if (jc) return [NaN, NaN, -1]
    ;[dats2, js] = dat(iy, im, id, 0.0)
    if (js < 0) return [NaN, NaN, -1]
    if (i === -1) dats1 = dats2
    const ddats = dats2 - dats1
    if (Math.abs(ddats) >= 0.5) {
      // Yes, leap second nearby: ensure UT1-UTC is "before" value.
      if (ddats * duts >= 0.0) duts -= ddats

      // UT1 for the start of the UTC day that ends in a leap.
      ;[d1, d2, jc] = cal2jd(iy, im, id)
      if (jc) return [NaN, NaN, -1]
      const us1 = d1
      const us2 = d2 - 1.0 + duts / DAYSEC

      // Is the UT1 after this point?
      let du = u1 - us1
      du += u2 - us2
      if (du > 0.0) {
        // Yes:  fraction of the current UTC day that has elapsed.
        fd = du * DAYSEC / (DAYSEC + ddats)

        // Ramp UT1-UTC to bring about ERFA's JD(UTC) convention.
        duts += ddats * (fd <= 1.0 ? fd : 1.0)
      }

      // Done.
      break
    }
    dats1 = dats2
  }

  // Subtract the (possibly adjusted) UT1-UTC from UT1 to give UTC.
  u2 -= duts / DAYSEC

  // Result, safeguarding precision.
  if (big1) {
    utc1 = u1
    utc2 = u2
  } else {
    utc1 = u2
    utc2 = u1
  }

  // Status.
  return [utc1, utc2, js]
}
