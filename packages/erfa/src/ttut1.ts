// Translated from ERFA 2.0.1 eraTtut1 (ttut1.c); see LICENSE.
import { DAYSEC } from './constants.ts'

/**
 * Time scale transformation: Terrestrial Time, TT, to Universal Time, UT1.
 *
 * Notes:
 * 1. tt1+tt2 is Julian Date, apportioned in any convenient way between the two arguments,
 *    for example where tt1 is the Julian Day Number and tt2 is the fraction of a day. The
 *    returned ut11,ut12 follow suit.
 * 2. The argument dt is classical Delta T.
 *
 * Reference: Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann
 * (ed), University Science Books (1992)
 *
 * @param tt1 TT as a 2-part Julian Date
 * @param tt2 TT as a 2-part Julian Date
 * @param dt TT-UT1 in seconds
 * @returns [ut11, ut12, status]: UT1 as a 2-part Julian Date, and status: 0 = OK
 */
export function ttut1(
  tt1: number,
  tt2: number,
  dt: number,
): [ut11: number, ut12: number, status: number] {
  let ut11: number, ut12: number

  // Result, safeguarding precision.
  const dtd = dt / DAYSEC
  if (Math.abs(tt1) > Math.abs(tt2)) {
    ut11 = tt1
    ut12 = tt2 - dtd
  } else {
    ut11 = tt1 - dtd
    ut12 = tt2
  }

  // Status (always OK).
  return [ut11, ut12, 0]
}
