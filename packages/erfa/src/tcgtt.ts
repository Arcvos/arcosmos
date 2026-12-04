// Translated from ERFA 2.0.1 eraTcgtt (tcgtt.c); see LICENSE.
import { DAYSEC, DJM0, DJM77, ELG, TTMTAI } from './constants.ts'

// 1977 Jan 1 00:00:32.184 TT, as MJD
const t77t = DJM77 + TTMTAI / DAYSEC

/**
 * Time scale transformation: Geocentric Coordinate Time, TCG, to Terrestrial Time, TT.
 *
 * Note: tcg1+tcg2 is Julian Date, apportioned in any convenient way between the two
 * arguments, for example where tcg1 is the Julian Day Number and tcg2 is the fraction of a
 * day. The returned tt1,tt2 follow suit.
 *
 * References:
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 * - IAU 2000 Resolution B1.9
 *
 * @param tcg1 TCG as a 2-part Julian Date
 * @param tcg2 TCG as a 2-part Julian Date
 * @returns [tt1, tt2, status]: TT as a 2-part Julian Date, and status: 0 = OK
 */
export function tcgtt(tcg1: number, tcg2: number): [tt1: number, tt2: number, status: number] {
  let tt1: number, tt2: number

  // Result, safeguarding precision.
  if (Math.abs(tcg1) > Math.abs(tcg2)) {
    tt1 = tcg1
    tt2 = tcg2 - ((tcg1 - DJM0) + (tcg2 - t77t)) * ELG
  } else {
    tt1 = tcg1 - ((tcg2 - DJM0) + (tcg1 - t77t)) * ELG
    tt2 = tcg2
  }

  // OK status.
  return [tt1, tt2, 0]
}
