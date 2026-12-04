// Translated from ERFA 2.0.1 eraJdcalf (jdcalf.c); see LICENSE.
import { dnint } from './internal.ts'
import { jd2cal } from './jd2cal.ts'

/**
 * Julian Date to Gregorian Calendar, expressed in a form convenient for formatting messages:
 * rounded to a specified precision.
 *
 * Notes:
 * 1. The Julian Date is apportioned in any convenient way between the arguments dj1 and dj2.
 *    For example, JD=2450123.7 could be given as (2450123.7, 0.0), the JD method;
 *    (2451545.0, -1421.3), the J2000 method; (2400000.5, 50123.2), the MJD method; or
 *    (2450123.5, 0.2), the date and time method.
 * 2. In early eras the conversion is from the "Proleptic Gregorian Calendar"; no account is
 *    taken of the date(s) of adoption of the Gregorian Calendar, nor is the AD/BC numbering
 *    convention observed.
 * 3. See also the function jd2cal.
 * 4. The number of decimal places ndp should be 4 or less if internal overflows are to be
 *    avoided on platforms which use 16-bit integers.
 * 5. Where the date is out of range (status -1), iymdf is NaN.
 *
 * Reference: Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann
 * (ed), University Science Books (1992), Section 12.92 (p604).
 *
 * @param ndp number of decimal places of days in fraction
 * @param dj1 dj1+dj2 = Julian Date (Note 1)
 * @param dj2 dj1+dj2 = Julian Date (Note 1)
 * @returns [iymdf, status]: year, month, day, fraction in Gregorian calendar, and status:
 *   -1 = date out of range, 0 = OK, +1 = ndp not 0-9 (interpreted as 0)
 */
export function jdcalf(
  ndp: number,
  dj1: number,
  dj2: number,
): [iymdf: [number, number, number, number], status: number] {
  let j: number, denom: number, d1: number, d2: number, d: number, f: number

  // Denominator of fraction (e.g. 100 for 2 decimal places).
  if (ndp >= 0 && ndp <= 9) {
    j = 0
    denom = Math.pow(10.0, ndp)
  } else {
    j = 1
    denom = 1.0
  }

  // Copy the date, big then small.
  if (Math.abs(dj1) >= Math.abs(dj2)) {
    d1 = dj1
    d2 = dj2
  } else {
    d1 = dj2
    d2 = dj1
  }

  // Realign to midnight (without rounding error).
  d1 -= 0.5

  // Separate day and fraction (as precisely as possible).
  d = dnint(d1)
  const f1 = d1 - d
  let djd = d
  d = dnint(d2)
  const f2 = d2 - d
  djd += d
  d = dnint(f1 + f2)
  f = (f1 - d) + f2
  if (f < 0.0) {
    f += 1.0
    d -= 1.0
  }
  djd += d

  // Round the total fraction to the specified number of places.
  const rf = dnint(f * denom) / denom

  // Re-align to noon.
  djd += 0.5

  // Convert to Gregorian calendar.
  const [iy, im, id, fd, js] = jd2cal(djd, rf)
  let iymdf: [number, number, number, number]
  if (js === 0) {
    f = fd
    iymdf = [iy, im, id, dnint(f * denom)]
  } else {
    j = js
    iymdf = [NaN, NaN, NaN, NaN]
  }

  // Return the status.
  return [iymdf, j]
}
