// Translated from ERFA 2.0.1 eraEpb (epb.c); see LICENSE.
import { DJ00, DTY } from './constants.ts'

/**
 * Julian Date to Besselian Epoch.
 *
 * Notes:
 * 1. Besselian Epoch is a method of expressing a moment in time as a year plus fraction.
 *    It was superseded by Julian Year (see the function epj).
 * 2. The start of a Besselian year is when the right ascension of the fictitious mean Sun
 *    is 18h 40m, and the unit is the tropical year. The conventional definition (see Lieske
 *    1979) is that Besselian Epoch B1900.0 is JD 2415020.31352 and the length of the year
 *    is 365.242198781 days.
 * 3. The time scale for the JD, originally Ephemeris Time, is TDB, which for all practical
 *    purposes in the present context is indistinguishable from TT.
 * 4. The Julian Date is supplied in two pieces, in the usual ERFA manner, which is designed
 *    to preserve time resolution. The Julian Date is available as a single number by adding
 *    dj1 and dj2. The maximum resolution is achieved if dj1 is 2451545.0 (J2000.0).
 *
 * Reference: Lieske, J.H., 1979. Astron.Astrophys., 73, 282.
 *
 * @param dj1 Julian Date (Notes 3,4)
 * @param dj2 Julian Date (Notes 3,4)
 * @returns Besselian Epoch
 */
export function epb(dj1: number, dj2: number): number {
  // J2000.0-B1900.0 (2415019.81352) in days
  const D1900 = 36524.68648

  return 1900.0 + ((dj1 - DJ00) + (dj2 + D1900)) / DTY
}
