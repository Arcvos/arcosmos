// Translated from ERFA 2.0.1 eraTttdb (tttdb.c); see LICENSE.
import { DAYSEC } from './constants.ts'

/**
 * Time scale transformation: Terrestrial Time, TT, to Barycentric Dynamical Time, TDB.
 *
 * Notes:
 * 1. tt1+tt2 is Julian Date, apportioned in any convenient way between the two arguments,
 *    for example where tt1 is the Julian Day Number and tt2 is the fraction of a day. The
 *    returned tdb1,tdb2 follow suit.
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
 * @param tt1 TT as a 2-part Julian Date
 * @param tt2 TT as a 2-part Julian Date
 * @param dtr TDB-TT in seconds
 * @returns [tdb1, tdb2, status]: TDB as a 2-part Julian Date, and status: 0 = OK
 */
export function tttdb(
  tt1: number,
  tt2: number,
  dtr: number,
): [tdb1: number, tdb2: number, status: number] {
  let tdb1: number, tdb2: number

  // Result, safeguarding precision.
  const dtrd = dtr / DAYSEC
  if (Math.abs(tt1) > Math.abs(tt2)) {
    tdb1 = tt1
    tdb2 = tt2 + dtrd
  } else {
    tdb1 = tt1 + dtrd
    tdb2 = tt2
  }

  // Status (always OK).
  return [tdb1, tdb2, 0]
}
