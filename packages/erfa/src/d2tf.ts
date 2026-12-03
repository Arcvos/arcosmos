// Translated from ERFA 2.0.1 eraD2tf (d2tf.c); see LICENSE.
import { DAYSEC } from './constants.ts'
import { dint, dnint } from './internal.ts'

/**
 * Decompose days to hours, minutes, seconds, fraction.
 *
 * Notes:
 * 1. The argument ndp is interpreted as follows:
 *
 *        ndp         resolution
 *         :      ...0000 00 00
 *        -7         1000 00 00
 *        -6          100 00 00
 *        -5           10 00 00
 *        -4            1 00 00
 *        -3            0 10 00
 *        -2            0 01 00
 *        -1            0 00 10
 *         0            0 00 01
 *         1            0 00 00.1
 *         2            0 00 00.01
 *         3            0 00 00.001
 *         :            0 00 00.000...
 *
 * 2. The largest positive useful value for ndp is determined by the size of days, the format
 *    of double on the target platform, and the risk of overflowing ihmsf[3]. On a typical
 *    platform, for days up to 1.0, the available floating-point precision might correspond
 *    to ndp=12. In C the practical limit is typically ndp=9, set by the capacity of a
 *    32-bit int; here the fields are numbers, exact as integers up to 2^53.
 * 3. The absolute value of days may exceed 1.0. In cases where it does not, it is up to the
 *    caller to test for and handle the case where days is very nearly 1.0 and rounds up to
 *    24 hours, by testing for ihmsf[0]=24 and setting ihmsf[0-3] to zero.
 *
 * @param ndp resolution (Note 1)
 * @param days interval in days
 * @returns [sign, ihmsf]: '+' or '-', and hours, minutes, seconds, fraction
 */
export function d2tf(
  ndp: number,
  days: number,
): [sign: '+' | '-', ihmsf: [number, number, number, number]] {
  let nrs: number, rs: number

  // Handle sign.
  const sign = days >= 0.0 ? '+' : '-'

  // Interval in seconds.
  let a = DAYSEC * Math.abs(days)

  // Pre-round if resolution coarser than 1s (then pretend ndp=1).
  if (ndp < 0) {
    nrs = 1
    for (let n = 1; n <= -ndp; n++) {
      nrs *= n === 2 || n === 4 ? 6 : 10
    }
    rs = nrs
    const w = a / rs
    a = rs * dnint(w)
  }

  // Express the unit of each field in resolution units.
  nrs = 1
  for (let n = 1; n <= ndp; n++) {
    nrs *= 10
  }
  rs = nrs
  const rm = rs * 60.0
  const rh = rm * 60.0

  // Round the interval and express in resolution units.
  a = dnint(rs * a)

  // Break into fields.
  let ah = a / rh
  ah = dint(ah)
  a -= ah * rh
  let am = a / rm
  am = dint(am)
  a -= am * rm
  let as = a / rs
  as = dint(as)
  const af = a - as * rs

  // Return results.
  return [sign, [ah, am, as, af]]
}
