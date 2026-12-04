// Translated from ERFA 2.0.1 eraUt1tt (ut1tt.c); see LICENSE.
import { DAYSEC } from './constants.ts'

/**
 * Time scale transformation: Universal Time, UT1, to Terrestrial Time, TT.
 *
 * Notes:
 * 1. ut11+ut12 is Julian Date, apportioned in any convenient way between the two arguments,
 *    for example where ut11 is the Julian Day Number and ut12 is the fraction of a day. The
 *    returned tt1,tt2 follow suit.
 * 2. The argument dt is classical Delta T.
 *
 * Reference: Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann
 * (ed), University Science Books (1992)
 *
 * @param ut11 UT1 as a 2-part Julian Date
 * @param ut12 UT1 as a 2-part Julian Date
 * @param dt TT-UT1 in seconds
 * @returns [tt1, tt2, status]: TT as a 2-part Julian Date, and status: 0 = OK
 */
export function ut1tt(
  ut11: number,
  ut12: number,
  dt: number,
): [tt1: number, tt2: number, status: number] {
  let tt1: number, tt2: number

  // Result, safeguarding precision.
  const dtd = dt / DAYSEC
  if (Math.abs(ut11) > Math.abs(ut12)) {
    tt1 = ut11
    tt2 = ut12 + dtd
  } else {
    tt1 = ut11 + dtd
    tt2 = ut12
  }

  // Status (always OK).
  return [tt1, tt2, 0]
}
