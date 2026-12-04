// Translated from ERFA 2.0.1 eraUtcut1 (utcut1.c); see LICENSE.
// eraDat's result is the variable dat in C, so the function is imported as eraDat here.
import { dat as eraDat } from './dat.ts'
import { jd2cal } from './jd2cal.ts'
import { taiut1 } from './taiut1.ts'
import { utctai } from './utctai.ts'

/**
 * Time scale transformation: Coordinated Universal Time, UTC, to Universal Time, UT1.
 *
 * Notes:
 * 1. utc1+utc2 is quasi Julian Date (see Note 2), apportioned in any convenient way between
 *    the two arguments, for example where utc1 is the Julian Day Number and utc2 is the
 *    fraction of a day.
 * 2. JD cannot unambiguously represent UTC during a leap second unless special measures are
 *    taken. The convention in the present function is that the JD day represents UTC days
 *    whether the length is 86399, 86400 or 86401 SI seconds.
 * 3. The warning status "dubious year" flags UTCs that predate the introduction of the time
 *    scale or that are too far in the future to be trusted. See dat for further details.
 * 4. The function dtf2d converts from calendar date and time of day into 2-part Julian Date,
 *    and in the case of UTC implements the leap-second-ambiguity convention described above.
 * 5. Delta UT1 can be obtained from tabulations provided by the International Earth Rotation
 *    and Reference Systems Service. It is the caller's responsibility to supply a dut1
 *    argument containing the UT1-UTC value that matches the given UTC.
 * 6. The returned ut11,ut12 are such that their sum is the UT1 Julian Date.
 * 7. Where the status is negative, ut11 and ut12 are NaN.
 *
 * References:
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 * - Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann (ed),
 *   University Science Books (1992)
 *
 * @param utc1 UTC as a 2-part quasi Julian Date (Notes 1-4)
 * @param utc2 UTC as a 2-part quasi Julian Date (Notes 1-4)
 * @param dut1 Delta UT1 = UT1-UTC in seconds (Note 5)
 * @returns [ut11, ut12, status]: UT1 as a 2-part Julian Date (Note 6), and status: +1 =
 *   dubious year (Note 3), 0 = OK, -1 = unacceptable date
 */
export function utcut1(
  utc1: number,
  utc2: number,
  dut1: number,
): [ut11: number, ut12: number, status: number] {
  // Look up TAI-UTC.
  const [iy, im, id, , jc] = jd2cal(utc1, utc2)
  if (jc) return [NaN, NaN, -1]
  let [dat, js] = eraDat(iy, im, id, 0.0)
  if (js < 0) return [NaN, NaN, -1]

  // Form UT1-TAI.
  const dta = dut1 - dat

  // UTC to TAI to UT1.
  const [tai1, tai2, jw] = utctai(utc1, utc2)
  if (jw < 0) {
    return [NaN, NaN, -1]
  } else if (jw > 0) {
    js = jw
  }
  const [ut11, ut12, jt] = taiut1(tai1, tai2, dta)
  if (jt) return [NaN, NaN, -1]

  // Status.
  return [ut11, ut12, js]
}
