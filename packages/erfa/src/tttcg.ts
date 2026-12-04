// Translated from ERFA 2.0.1 eraTttcg (tttcg.c); see LICENSE.
import { DAYSEC, DJM0, DJM77, ELG, TTMTAI } from './constants.ts'

// 1977 Jan 1 00:00:32.184 TT, as MJD
const t77t = DJM77 + TTMTAI / DAYSEC

// TT to TCG rate
const elgg = ELG / (1.0 - ELG)

/**
 * Time scale transformation: Terrestrial Time, TT, to Geocentric Coordinate Time, TCG.
 *
 * Note: tt1+tt2 is Julian Date, apportioned in any convenient way between the two arguments,
 * for example where tt1 is the Julian Day Number and tt2 is the fraction of a day. The
 * returned tcg1,tcg2 follow suit.
 *
 * References:
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 * - IAU 2000 Resolution B1.9
 *
 * @param tt1 TT as a 2-part Julian Date
 * @param tt2 TT as a 2-part Julian Date
 * @returns [tcg1, tcg2, status]: TCG as a 2-part Julian Date, and status: 0 = OK
 */
export function tttcg(tt1: number, tt2: number): [tcg1: number, tcg2: number, status: number] {
  let tcg1: number, tcg2: number

  // Result, safeguarding precision.
  if (Math.abs(tt1) > Math.abs(tt2)) {
    tcg1 = tt1
    tcg2 = tt2 + ((tt1 - DJM0) + (tt2 - t77t)) * elgg
  } else {
    tcg1 = tt1 + ((tt2 - DJM0) + (tt1 - t77t)) * elgg
    tcg2 = tt2
  }

  // Status (always OK).
  return [tcg1, tcg2, 0]
}
