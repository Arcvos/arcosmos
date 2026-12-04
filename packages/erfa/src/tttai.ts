// Translated from ERFA 2.0.1 eraTttai (tttai.c); see LICENSE.
import { DAYSEC, TTMTAI } from './constants.ts'

// TT minus TAI (days).
const dtat = TTMTAI / DAYSEC

/**
 * Time scale transformation: Terrestrial Time, TT, to International Atomic Time, TAI.
 *
 * Note: tt1+tt2 is Julian Date, apportioned in any convenient way between the two arguments,
 * for example where tt1 is the Julian Day Number and tt2 is the fraction of a day. The
 * returned tai1,tai2 follow suit.
 *
 * References:
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 * - Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann (ed),
 *   University Science Books (1992)
 *
 * @param tt1 TT as a 2-part Julian Date
 * @param tt2 TT as a 2-part Julian Date
 * @returns [tai1, tai2, status]: TAI as a 2-part Julian Date, and status: 0 = OK
 */
export function tttai(tt1: number, tt2: number): [tai1: number, tai2: number, status: number] {
  let tai1: number, tai2: number

  // Result, safeguarding precision.
  if (Math.abs(tt1) > Math.abs(tt2)) {
    tai1 = tt1
    tai2 = tt2 - dtat
  } else {
    tai1 = tt1 - dtat
    tai2 = tt2
  }

  // Status (always OK).
  return [tai1, tai2, 0]
}
