// Translated from ERFA 2.0.1 eraUt1tai (ut1tai.c); see LICENSE.
import { DAYSEC } from './constants.ts'

/**
 * Time scale transformation: Universal Time, UT1, to International Atomic Time, TAI.
 *
 * Notes:
 * 1. ut11+ut12 is Julian Date, apportioned in any convenient way between the two arguments,
 *    for example where ut11 is the Julian Day Number and ut12 is the fraction of a day. The
 *    returned tai1,tai2 follow suit.
 * 2. The argument dta, i.e. UT1-TAI, is an observed quantity, and is available from IERS
 *    tabulations.
 *
 * Reference: Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann
 * (ed), University Science Books (1992)
 *
 * @param ut11 UT1 as a 2-part Julian Date
 * @param ut12 UT1 as a 2-part Julian Date
 * @param dta UT1-TAI in seconds
 * @returns [tai1, tai2, status]: TAI as a 2-part Julian Date, and status: 0 = OK
 */
export function ut1tai(
  ut11: number,
  ut12: number,
  dta: number,
): [tai1: number, tai2: number, status: number] {
  let tai1: number, tai2: number

  // Result, safeguarding precision.
  const dtad = dta / DAYSEC
  if (Math.abs(ut11) > Math.abs(ut12)) {
    tai1 = ut11
    tai2 = ut12 - dtad
  } else {
    tai1 = ut11 - dtad
    tai2 = ut12
  }

  // Status (always OK).
  return [tai1, tai2, 0]
}
