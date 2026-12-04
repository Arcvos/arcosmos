// Translated from ERFA 2.0.1 eraTaitt (taitt.c); see LICENSE.
import { DAYSEC, TTMTAI } from './constants.ts'

// TT minus TAI (days).
const dtat = TTMTAI / DAYSEC

/**
 * Time scale transformation: International Atomic Time, TAI, to Terrestrial Time, TT.
 *
 * Note: tai1+tai2 is Julian Date, apportioned in any convenient way between the two
 * arguments, for example where tai1 is the Julian Day Number and tai2 is the fraction of a
 * day. The returned tt1,tt2 follow suit.
 *
 * References:
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 * - Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann (ed),
 *   University Science Books (1992)
 *
 * @param tai1 TAI as a 2-part Julian Date
 * @param tai2 TAI as a 2-part Julian Date
 * @returns [tt1, tt2, status]: TT as a 2-part Julian Date, and status: 0 = OK
 */
export function taitt(tai1: number, tai2: number): [tt1: number, tt2: number, status: number] {
  let tt1: number, tt2: number

  // Result, safeguarding precision.
  if (Math.abs(tai1) > Math.abs(tai2)) {
    tt1 = tai1
    tt2 = tai2 + dtat
  } else {
    tt1 = tai1 + dtat
    tt2 = tai2
  }

  // Status (always OK).
  return [tt1, tt2, 0]
}
