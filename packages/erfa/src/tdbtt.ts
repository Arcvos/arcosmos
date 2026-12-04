// Translated from ERFA 2.0.1 eraTdbtt (tdbtt.c); see LICENSE.
import { DAYSEC } from './constants.ts'

/**
 * Time scale transformation: Barycentric Dynamical Time, TDB, to Terrestrial Time, TT.
 *
 * Notes:
 * 1. tdb1+tdb2 is Julian Date, apportioned in any convenient way between the two arguments,
 *    for example where tdb1 is the Julian Day Number and tdb2 is the fraction of a day. The
 *    returned tt1,tt2 follow suit.
 * 2. The argument dtr represents the quasi-periodic component of the GR transformation
 *    between TT and TCB. It is dependent upon the adopted solar-system ephemeris, and can be
 *    obtained by numerical integration, by interrogating a precomputed time ephemeris or by
 *    evaluating a model such as that implemented in the ERFA function dtdb. The quantity is
 *    dominated by an annual term of 1.7 ms amplitude.
 * 3. TDB is essentially the same as Teph, the time argument for the JPL solar system
 *    ephemerides.
 *
 * References:
 * - McCarthy, D. D., Petit, G. (eds.), IERS Conventions (2003), IERS Technical Note No. 32,
 *   BKG (2004)
 * - IAU 2006 Resolution 3
 *
 * @param tdb1 TDB as a 2-part Julian Date
 * @param tdb2 TDB as a 2-part Julian Date
 * @param dtr TDB-TT in seconds
 * @returns [tt1, tt2, status]: TT as a 2-part Julian Date, and status: 0 = OK
 */
export function tdbtt(
  tdb1: number,
  tdb2: number,
  dtr: number,
): [tt1: number, tt2: number, status: number] {
  let tt1: number, tt2: number

  // Result, safeguarding precision.
  const dtrd = dtr / DAYSEC
  if (Math.abs(tdb1) > Math.abs(tdb2)) {
    tt1 = tdb1
    tt2 = tdb2 - dtrd
  } else {
    tt1 = tdb1 - dtrd
    tt2 = tdb2
  }

  // Status (always OK).
  return [tt1, tt2, 0]
}
