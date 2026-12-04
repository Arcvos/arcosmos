// Translated from ERFA 2.0.1 eraTaiut1 (taiut1.c); see LICENSE.
import { DAYSEC } from './constants.ts'

/**
 * Time scale transformation: International Atomic Time, TAI, to Universal Time, UT1.
 *
 * Notes:
 * 1. tai1+tai2 is Julian Date, apportioned in any convenient way between the two arguments,
 *    for example where tai1 is the Julian Day Number and tai2 is the fraction of a day. The
 *    returned ut11,ut12 follow suit.
 * 2. The argument dta, i.e. UT1-TAI, is an observed quantity, and is available from IERS
 *    tabulations.
 *
 * Reference: Explanatory Supplement to the Astronomical Almanac, P. Kenneth Seidelmann
 * (ed), University Science Books (1992)
 *
 * @param tai1 TAI as a 2-part Julian Date
 * @param tai2 TAI as a 2-part Julian Date
 * @param dta UT1-TAI in seconds
 * @returns [ut11, ut12, status]: UT1 as a 2-part Julian Date, and status: 0 = OK
 */
export function taiut1(
  tai1: number,
  tai2: number,
  dta: number,
): [ut11: number, ut12: number, status: number] {
  let ut11: number, ut12: number

  // Result, safeguarding precision.
  const dtad = dta / DAYSEC
  if (Math.abs(tai1) > Math.abs(tai2)) {
    ut11 = tai1
    ut12 = tai2 + dtad
  } else {
    ut11 = tai1 + dtad
    ut12 = tai2
  }

  // Status (always OK).
  return [ut11, ut12, 0]
}
