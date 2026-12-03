// Translated from ERFA 2.0.1 eraEpj (epj.c); see LICENSE.
import { DJ00, DJY } from './constants.ts'

/**
 * Julian Date to Julian Epoch.
 *
 * Notes:
 * 1. Julian Epoch is a method of expressing a moment in time as a year plus fraction.
 * 2. Julian Epoch J2000.0 is 2000 Jan 1.5, and the length of the year is 365.25 days.
 * 3. For historical reasons, the time scale formally associated with Julian Epoch is TDB
 *    (or TT, near enough). However, Julian Epoch can be used more generally as a
 *    calendrical convention to represent other time scales such as TAI and TCB. This is
 *    analogous to Julian Date, which was originally defined specifically as a way of
 *    representing Universal Times but is now routinely used for any of the regular time
 *    scales.
 * 4. The Julian Date is supplied in two pieces, in the usual ERFA manner, which is designed
 *    to preserve time resolution. The Julian Date is available as a single number by adding
 *    dj1 and dj2. The maximum resolution is achieved if dj1 is 2451545.0 (J2000.0).
 *
 * Reference: Lieske, J.H., 1979, Astron.Astrophys. 73, 282.
 *
 * @param dj1 Julian Date (Note 4)
 * @param dj2 Julian Date (Note 4)
 * @returns Julian Epoch
 */
export function epj(dj1: number, dj2: number): number {
  const epj = 2000.0 + ((dj1 - DJ00) + dj2) / DJY

  return epj
}
