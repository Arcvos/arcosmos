// Translated from ERFA 2.0.1 eraA2tf (a2tf.c); see LICENSE.
import { D2PI } from './constants.ts'
import { d2tf } from './d2tf.ts'

/**
 * Decompose radians into hours, minutes, seconds, fraction.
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
 * 2. The largest positive useful value for ndp is determined by the size of angle, the
 *    format of doubles on the target platform, and the risk of overflowing ihmsf[3]. On a
 *    typical platform, for angle up to 2pi, the available floating-point precision might
 *    correspond to ndp=12. In C the practical limit is typically ndp=9, set by the capacity
 *    of a 32-bit int; here the fields are numbers, exact as integers up to 2^53.
 * 3. The absolute value of angle may exceed 2pi. In cases where it does not, it is up to
 *    the caller to test for and handle the case where angle is very nearly 2pi and rounds
 *    up to 24 hours, by testing for ihmsf[0]=24 and setting ihmsf[0-3] to zero.
 *
 * @param ndp resolution (Note 1)
 * @param angle angle in radians
 * @returns [sign, ihmsf]: '+' or '-', and hours, minutes, seconds, fraction
 */
export function a2tf(
  ndp: number,
  angle: number,
): [sign: '+' | '-', ihmsf: [number, number, number, number]] {
  // Scale then use days to h,m,s function.
  return d2tf(ndp, angle / D2PI)
}
