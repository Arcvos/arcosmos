// Translated from ERFA 2.0.1 eraJd2cal (jd2cal.c); see LICENSE.
import { dnint, gmax, idiv } from './internal.ts'

/** C's DBL_EPSILON (float.h): 2^-52. */
const DBL_EPSILON = Number.EPSILON

/**
 * Julian Date to Gregorian year, month, day, and fraction of a day.
 *
 * Notes:
 * 1. The earliest valid date is -68569.5 (-4900 March 1). The largest value accepted is 1e9.
 *    C computes the day number in a long, which is 32 bits on Windows: there, Julian Dates
 *    past about 5.4e8 overflow. This gives the 64-bit result.
 * 2. The Julian Date is apportioned in any convenient way between the arguments dj1 and dj2.
 *    For example, JD=2450123.7 could be given as (2450123.7, 0.0), the JD method;
 *    (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD method; or
 *    (2450123.5, 0.2), the date and time method. Separating integer and fraction uses the
 *    "compensated summation" algorithm of Kahan-Neumaier to preserve as much precision as
 *    possible irrespective of the jd1+jd2 apportionment.
 * 3. In early eras the conversion is from the "proleptic Gregorian calendar"; no account is
 *    taken of the date(s) of adoption of the Gregorian calendar, nor is the AD/BC numbering
 *    convention observed.
 * 4. Where the date is unacceptable (status -1), the outputs are NaN.
 *
 * References:
 * - Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann (ed),
 *   University Science Books (1992), Section 12.92 (p604).
 * - Klein, A., A Generalized Kahan-Babuska-Summation-Algorithm. Computing, 76, 279-293
 *   (2006), Section 3.
 *
 * @param dj1 Julian Date (Notes 1, 2)
 * @param dj2 Julian Date (Notes 1, 2)
 * @returns [iy, im, id, fd, status]: year, month, day, fraction of day, and status: 0 = OK,
 *   -1 = unacceptable date (Note 1)
 */
export function jd2cal(
  dj1: number,
  dj2: number,
): [iy: number, im: number, id: number, fd: number, status: number] {
  // Minimum and maximum allowed JD
  const DJMIN = -68569.5
  const DJMAX = 1e9

  let jd: number, i: number, l: number, n: number, k: number
  let d: number, s: number, cs: number, x: number, t: number, f: number
  const v: number[] = []

  // Verify date is acceptable.
  const dj = dj1 + dj2
  if (dj < DJMIN || dj > DJMAX) return [NaN, NaN, NaN, NaN, -1]

  // Separate day and fraction (where -0.5 <= fraction < 0.5).
  d = dnint(dj1)
  const f1 = dj1 - d
  jd = d
  d = dnint(dj2)
  const f2 = dj2 - d
  jd += d

  // Compute f1+f2+0.5 using compensated summation (Klein 2006).
  s = 0.5
  cs = 0.0
  v[0] = f1
  v[1] = f2
  for (i = 0; i < 2; i++) {
    x = v[i]!
    t = s + x
    cs += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s
    s = t
    if (s >= 1.0) {
      jd++
      s -= 1.0
    }
  }
  f = s + cs
  cs = f - s

  // Deal with negative f.
  if (f < 0.0) {
    // Compensated summation: assume that |s| <= 1.0.
    f = s + 1.0
    cs += (1.0 - f) + s
    s = f
    f = s + cs
    cs = f - s
    jd--
  }

  // Deal with f that is 1.0 or more (when rounded to double).
  if ((f - 1.0) >= -DBL_EPSILON / 4.0) {
    // Compensated summation: assume that |s| <= 1.0.
    t = s - 1.0
    cs += (s - t) - 1.0
    s = t
    f = s + cs
    if (-DBL_EPSILON / 2.0 < f) {
      jd++
      f = gmax(f, 0.0)
    }
  }

  // Express day in Gregorian calendar.
  l = jd + 68569
  n = idiv(4 * l, 146097)
  l -= idiv(146097 * n + 3, 4)
  i = idiv(4000 * (l + 1), 1461001)
  l -= idiv(1461 * i, 4) - 31
  k = idiv(80 * l, 2447)
  const id = l - idiv(2447 * k, 80)
  l = idiv(k, 11)
  const im = k + 2 - 12 * l
  const iy = 100 * (n - 49) + i + l
  const fd = f

  // Success.
  return [iy, im, id, fd, 0]
}
