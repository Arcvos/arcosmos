// Translated from ERFA 2.0.1 eraDtf2d (dtf2d.c); see LICENSE.
import { cal2jd } from './cal2jd.ts'
import { DAYSEC } from './constants.ts'
import { dat } from './dat.ts'
import { jd2cal } from './jd2cal.ts'

/**
 * Encode date and time fields into 2-part Julian Date (or in the case of UTC a quasi-JD
 * form that includes special provision for leap seconds).
 *
 * Notes:
 * 1. scale identifies the time scale. Only the value "UTC" (in upper case) is significant,
 *    and enables handling of leap seconds (see Note 4). It is compared as C's strcmp does,
 *    exactly.
 * 2. For calendar conventions and limitations, see cal2jd.
 * 3. The sum of the results, d1+d2, is Julian Date, where normally d1 is the Julian Day
 *    Number and d2 is the fraction of a day. In the case of UTC, where the use of JD is
 *    problematical, special conventions apply: see the next note.
 * 4. JD cannot unambiguously represent UTC during a leap second unless special measures are
 *    taken. The ERFA internal convention is that the quasi-JD day represents UTC days
 *    whether the length is 86399, 86400 or 86401 SI seconds. In the 1960-1972 era there
 *    were smaller jumps (in either direction) each time the linear UTC(TAI) expression was
 *    changed, and these "mini-leaps" are also included in the ERFA convention. So d2 is the
 *    time of day in seconds divided by that day's length: 23:59:60.5 on a day ending in a
 *    leap second is 86400.5/86401 of a day.
 * 5. The warning status "time is after end of day" usually means that the sec argument is
 *    greater than 60.0. However, in a day ending in a leap second the limit changes to 61.0
 *    (or 59.0 in the case of a negative leap second).
 * 6. The warning status "dubious year" flags UTCs that predate the introduction of the time
 *    scale or that are too far in the future to be trusted. See dat for further details.
 * 7. Only in the case of continuous and regular time scales (TAI, TT, TCG, TCB and TDB) is
 *    the result d1+d2 a Julian Date, strictly speaking. In the other cases (UT1 and UTC) the
 *    result must be used with circumspection; in particular the difference between two such
 *    results cannot be interpreted as a precise time interval.
 * 8. The year, month, day, hour and minute are integers in C. Where the status is
 *    negative, d1 and d2 are NaN.
 *
 * @param scale time scale ID (Note 1)
 * @param iy year in Gregorian calendar (Note 2)
 * @param im month in Gregorian calendar (Note 2)
 * @param id day in Gregorian calendar (Note 2)
 * @param ihr hour
 * @param imn minute
 * @param sec seconds
 * @returns [d1, d2, status]: 2-part Julian Date (Notes 3, 4), and status: +3 = both of next
 *   two, +2 = time is after end of day (Note 5), +1 = dubious year (Note 6), 0 = OK, -1 =
 *   bad year, -2 = bad month, -3 = bad day, -4 = bad hour, -5 = bad minute, -6 = bad second
 *   (<0)
 */
export function dtf2d(
  scale: string,
  iy: number,
  im: number,
  id: number,
  ihr: number,
  imn: number,
  sec: number,
): [d1: number, d2: number, status: number] {
  let js: number, iy2: number, im2: number, id2: number
  let dj: number, w: number, dat0: number, dat12: number, dat24: number

  // Today's Julian Day Number.
  ;[dj, w, js] = cal2jd(iy, im, id)
  if (js) return [NaN, NaN, js]
  dj += w

  // Day length and final minute length in seconds (provisional).
  let day = DAYSEC
  let seclim = 60.0

  // Deal with the UTC leap second case.
  if (scale === 'UTC') {
    // TAI-UTC at 0h today.
    ;[dat0, js] = dat(iy, im, id, 0.0)
    if (js < 0) return [NaN, NaN, js]

    // TAI-UTC at 12h today (to detect drift).
    ;[dat12, js] = dat(iy, im, id, 0.5)
    if (js < 0) return [NaN, NaN, js]

    // TAI-UTC at 0h tomorrow (to detect jumps).
    ;[iy2, im2, id2, w, js] = jd2cal(dj, 1.5)
    if (js) return [NaN, NaN, js]
    ;[dat24, js] = dat(iy2, im2, id2, 0.0)
    if (js < 0) return [NaN, NaN, js]

    // Any sudden change in TAI-UTC between today and tomorrow.
    const dleap = dat24 - (2.0 * dat12 - dat0)

    // If leap second day, correct the day and final minute lengths.
    day += dleap
    if (ihr === 23 && imn === 59) seclim += dleap

    // End of UTC-specific actions.
  }

  // Validate the time.
  if (ihr >= 0 && ihr <= 23) {
    if (imn >= 0 && imn <= 59) {
      if (sec >= 0.0) {
        if (sec >= seclim) {
          js += 2
        }
      } else {
        js = -6
      }
    } else {
      js = -5
    }
  } else {
    js = -4
  }
  if (js < 0) return [NaN, NaN, js]

  // The time in days.
  const time = (60.0 * (60 * ihr + imn) + sec) / day

  // Return the date and time.
  const d1 = dj
  const d2 = time

  // Status.
  return [d1, d2, js]
}
