// Translated from ERFA 2.0.1 eraDat (dat.c); see LICENSE.
import { cal2jd } from './cal2jd.ts'
import { datini } from './datini.ts'
import type { LeapSecond } from './datini.ts'

// Release year for this version of eraDat
const IYV = 2023

// Reference dates (MJD) and drift rates (s/day), pre leap seconds
const drift: readonly (readonly [number, number])[] = [
  [37300.0, 0.0012960],
  [37300.0, 0.0012960],
  [37300.0, 0.0012960],
  [37665.0, 0.0011232],
  [37665.0, 0.0011232],
  [38761.0, 0.0012960],
  [38761.0, 0.0012960],
  [38761.0, 0.0012960],
  [38761.0, 0.0012960],
  [38761.0, 0.0012960],
  [38761.0, 0.0012960],
  [38761.0, 0.0012960],
  [39126.0, 0.0025920],
  [39126.0, 0.0025920],
]

// Number of Delta(AT) expressions before leap seconds were introduced
const NERA1 = drift.length

// Dates and Delta(AT)s
const _changes: readonly LeapSecond[] = [
  { iyear: 1960, month: 1, delat: 1.4178180 },
  { iyear: 1961, month: 1, delat: 1.4228180 },
  { iyear: 1961, month: 8, delat: 1.3728180 },
  { iyear: 1962, month: 1, delat: 1.8458580 },
  { iyear: 1963, month: 11, delat: 1.9458580 },
  { iyear: 1964, month: 1, delat: 3.2401300 },
  { iyear: 1964, month: 4, delat: 3.3401300 },
  { iyear: 1964, month: 9, delat: 3.4401300 },
  { iyear: 1965, month: 1, delat: 3.5401300 },
  { iyear: 1965, month: 3, delat: 3.6401300 },
  { iyear: 1965, month: 7, delat: 3.7401300 },
  { iyear: 1965, month: 9, delat: 3.8401300 },
  { iyear: 1966, month: 1, delat: 4.3131700 },
  { iyear: 1968, month: 2, delat: 4.2131700 },
  { iyear: 1972, month: 1, delat: 10.0 },
  { iyear: 1972, month: 7, delat: 11.0 },
  { iyear: 1973, month: 1, delat: 12.0 },
  { iyear: 1974, month: 1, delat: 13.0 },
  { iyear: 1975, month: 1, delat: 14.0 },
  { iyear: 1976, month: 1, delat: 15.0 },
  { iyear: 1977, month: 1, delat: 16.0 },
  { iyear: 1978, month: 1, delat: 17.0 },
  { iyear: 1979, month: 1, delat: 18.0 },
  { iyear: 1980, month: 1, delat: 19.0 },
  { iyear: 1981, month: 7, delat: 20.0 },
  { iyear: 1982, month: 7, delat: 21.0 },
  { iyear: 1983, month: 7, delat: 22.0 },
  { iyear: 1985, month: 7, delat: 23.0 },
  { iyear: 1988, month: 1, delat: 24.0 },
  { iyear: 1990, month: 1, delat: 25.0 },
  { iyear: 1991, month: 1, delat: 26.0 },
  { iyear: 1992, month: 7, delat: 27.0 },
  { iyear: 1993, month: 7, delat: 28.0 },
  { iyear: 1994, month: 7, delat: 29.0 },
  { iyear: 1996, month: 1, delat: 30.0 },
  { iyear: 1997, month: 7, delat: 31.0 },
  { iyear: 1999, month: 1, delat: 32.0 },
  { iyear: 2006, month: 1, delat: 33.0 },
  { iyear: 2009, month: 1, delat: 34.0 },
  { iyear: 2012, month: 7, delat: 35.0 },
  { iyear: 2015, month: 7, delat: 36.0 },
  { iyear: 2017, month: 1, delat: 37.0 },
]

// Number of Delta(AT) changes
const _NDAT = _changes.length

/**
 * For a given UTC date, calculate Delta(AT) = TAI-UTC.
 *
 * IMPORTANT: a new version of this function must be produced whenever a new leap second is
 * announced (latest leap second: 2016 December 31), with a new line in the table of changes
 * and IYV set to the current year. Between releases, setLeapSeconds replaces the table at
 * run time, as pyerfa and Astropy do.
 *
 * Notes:
 * 1. UTC began at 1960 January 1.0 (JD 2436934.5) and it is improper to call the function
 *    with an earlier date. If this is attempted, zero is returned together with a warning
 *    status. Because leap seconds cannot, in principle, be predicted in advance, a reliable
 *    check for dates beyond the valid range is impossible. To guard against gross errors, a
 *    year five or more after the release year of the present function (IYV, 2023) is
 *    considered dubious: from 2029 on. In this case a warning status is returned but the
 *    result is computed in the normal way. For both too-early and too-late years, the
 *    warning status is +1. This is distinct from the error status -1, which signifies a year
 *    so early that JD could not be computed. "Too early" is before the first year of the
 *    table in use.
 * 2. If the specified date is for a day which ends with a leap second, the TAI-UTC value
 *    returned is for the period leading up to the leap second. If the date is for a day
 *    which begins as a leap second ends, the TAI-UTC returned is for the period following
 *    the leap second.
 * 3. The day number must be in the normal calendar range, for example 1 through 30 for
 *    April. The "almanac" convention of allowing such dates as January 0 and December 32 is
 *    not supported in this function, in order to avoid confusion near leap seconds.
 * 4. The fraction of day is used only for dates before the introduction of leap seconds, the
 *    first of which occurred at the end of 1971. It is tested for validity (0 to 1 is the
 *    valid range) even if not used; if invalid, zero is used and status -4 is returned. For
 *    many applications, setting fd to zero is acceptable; the resulting error is always less
 *    than 3 ms (and occurs only pre-1972).
 * 5. The status value returned in the case where there are multiple errors refers to the
 *    first error detected. For example, if the month and day are 13 and 32 respectively,
 *    status -2 (bad month) will be returned. The "internal error" status refers to a case
 *    that is impossible with the built-in table.
 * 6. In cases where a valid result is not available, zero is returned.
 * 7. The pre-1972 drift applies to the first 14 rows of the table in use, whatever it holds:
 *    a replacement table (setLeapSeconds) must keep the built-in table's first 14 rows.
 *
 * References:
 * - For dates from 1961 January 1 onwards, the expressions from the file
 *   ftp://maia.usno.navy.mil/ser7/tai-utc.dat are used.
 * - The 5ms timestep at 1961 January 1 is taken from 2.58.1 (p87) of the 1992 Explanatory
 *   Supplement.
 *
 * @param iy UTC: year (Notes 1 and 2)
 * @param im month (Note 2)
 * @param id day (Notes 2 and 3)
 * @param fd fraction of day (Note 4)
 * @returns [deltat, status]: TAI minus UTC in seconds, and status (Note 5): 1 = dubious
 *   year (Note 1), 0 = OK, -1 = bad year, -2 = bad month, -3 = bad day (Note 3), -4 = bad
 *   fraction (Note 4), -5 = internal error (Note 5)
 */
export function dat(
  iy: number,
  im: number,
  id: number,
  fd: number,
): [deltat: number, status: number] {
  // Get/initialise leap-second if needed
  const [NDAT, changes] = datini(_changes, _NDAT)

  // Miscellaneous local variables
  let i: number

  // Initialize the result to zero.
  let da = 0.0
  let deltat = da

  // If invalid fraction of a day, set error status and give up.
  if (fd < 0.0 || fd > 1.0) return [deltat, -4]

  // Convert the date into an MJD.
  const [, djm, js] = cal2jd(iy, im, id)
  let j = js

  // If invalid year, month, or day, give up.
  if (j < 0) return [deltat, j]

  // If pre-UTC year, set warning status and give up.
  if (iy < changes[0]!.iyear) return [deltat, 1]

  // If suspiciously late year, set warning status but proceed.
  if (iy > IYV + 5) j = 1

  // Combine year and month to form a date-ordered integer...
  const m = 12 * iy + im

  // ...and use it to find the preceding table entry.
  for (i = NDAT - 1; i >= 0; i--) {
    if (m >= 12 * changes[i]!.iyear + changes[i]!.month) break
  }

  // Prevent underflow warnings.
  if (i < 0) return [deltat, -5]

  // Get the Delta(AT).
  da = changes[i]!.delat

  // If pre-1972, adjust for drift.
  if (i < NERA1) da += (djm + fd - drift[i]![0]) * drift[i]![1]

  // Return the Delta(AT) value.
  deltat = da

  // Return the status.
  return [deltat, j]
}
