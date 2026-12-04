// Translated from ERFA 2.0.1 eraCal2jd (cal2jd.c); see LICENSE.
import { DJM0 } from './constants.ts'
import { idiv } from './internal.ts'

// Month lengths in days
const mtab = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const

/**
 * Gregorian Calendar to Julian Date.
 *
 * Notes:
 * 1. The algorithm used is valid from -4800 March 1, but this implementation rejects dates
 *    before -4799 January 1.
 * 2. The Julian Date is returned in two pieces, in the usual ERFA manner, which is designed
 *    to preserve time resolution. The Julian Date is available as a single number by adding
 *    djm0 and djm.
 * 3. In early eras the conversion is from the "Proleptic Gregorian Calendar"; no account is
 *    taken of the date(s) of adoption of the Gregorian Calendar, nor is the AD/BC numbering
 *    convention observed.
 * 4. The year, month and day are integers in C; C's integer division (truncating toward
 *    zero) is kept. Where the JD isn't computed (status -1 or -2), djm0 and djm are NaN.
 *
 * Reference: Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann
 * (ed), University Science Books (1992), Section 12.92 (p604).
 *
 * @param iy year in Gregorian calendar (Note 1)
 * @param im month in Gregorian calendar (Note 1)
 * @param id day in Gregorian calendar (Note 1)
 * @returns [djm0, djm, status]: MJD zero-point (always 2400000.5), Modified Julian Date for
 *   0 hrs, and status: 0 = OK, -1 = bad year (Note 3: JD not computed), -2 = bad month (JD
 *   not computed), -3 = bad day (JD computed)
 */
export function cal2jd(
  iy: number,
  im: number,
  id: number,
): [djm0: number, djm: number, status: number] {
  // Earliest year allowed (4800BC)
  const IYMIN = -4799

  // Preset status.
  let j = 0

  // Validate year and month.
  if (iy < IYMIN) return [NaN, NaN, -1]
  if (im < 1 || im > 12) return [NaN, NaN, -2]

  // If February in a leap year, 1, otherwise 0.
  const ly = im === 2 && !(iy % 4) && (iy % 100 || !(iy % 400)) ? 1 : 0

  // Validate day, taking into account leap years.
  if (id < 1 || id > mtab[im - 1]! + ly) j = -3

  // Return result.
  const my = idiv(im - 14, 12)
  const iypmy = iy + my
  const djm0 = DJM0
  const djm =
    idiv(1461 * (iypmy + 4800), 4) +
    idiv(367 * (im - 2 - 12 * my), 12) -
    idiv(3 * idiv(iypmy + 4900, 100), 4) +
    id -
    2432076

  // Return status.
  return [djm0, djm, j]
}
