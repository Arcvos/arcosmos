// Translated from ERFA 2.0.1 eraD2dtf (d2dtf.c); see LICENSE.
import { DAYSEC } from './constants.ts'
import { d2tf } from './d2tf.ts'
import { dat } from './dat.ts'
import { jd2cal } from './jd2cal.ts'

/** The outputs of an unacceptable date: ERFA leaves them unset. */
function unacceptable(): ReturnType<typeof d2dtf> {
  return [NaN, NaN, NaN, [NaN, NaN, NaN, NaN], -1]
}

/**
 * Format for output a 2-part Julian Date (or in the case of UTC a quasi-JD form that
 * includes special provision for leap seconds).
 *
 * Notes:
 * 1. scale identifies the time scale. Only the value "UTC" (in upper case) is significant,
 *    and enables handling of leap seconds (see Note 4). It is compared as C's strcmp does,
 *    exactly.
 * 2. ndp is the number of decimal places in the seconds field, and can have negative as well
 *    as positive values, such as:
 *
 *        ndp         resolution
 *        -4            1 00 00
 *        -3            0 10 00
 *        -2            0 01 00
 *        -1            0 00 10
 *         0            0 00 01
 *         1            0 00 00.1
 *         2            0 00 00.01
 *         3            0 00 00.001
 *
 *    The limits are platform dependent, but a safe range is -5 to +9.
 * 3. d1+d2 is Julian Date, apportioned in any convenient way between the two arguments, for
 *    example where d1 is the Julian Day Number and d2 is the fraction of a day. In the case
 *    of UTC, where the use of JD is problematical, special conventions apply: see the next
 *    note.
 * 4. JD cannot unambiguously represent UTC during a leap second unless special measures are
 *    taken. The ERFA internal convention is that the quasi-JD day represents UTC days
 *    whether the length is 86399, 86400 or 86401 SI seconds. In the 1960-1972 era there
 *    were smaller jumps (in either direction) each time the linear UTC(TAI) expression was
 *    changed, and these "mini-leaps" are also included in the ERFA convention.
 * 5. The warning status "dubious year" flags UTCs that predate the introduction of the time
 *    scale or that are too far in the future to be trusted. See dat for further details.
 *    As in ERFA, the status is that of the last step taken: for UTC, dat for the next day.
 *    When the time rounds up to 24h, it is that of finding the next day's date, 0, so the
 *    warning is lost.
 * 6. For calendar conventions and limitations, see cal2jd. Where the date is unacceptable
 *    (status -1), the outputs are NaN.
 *
 * @param scale time scale ID (Note 1)
 * @param ndp resolution (Note 2)
 * @param d1 time as a 2-part Julian Date (Notes 3, 4)
 * @param d2 time as a 2-part Julian Date (Notes 3, 4)
 * @returns [iy, im, id, ihmsf, status]: year, month, day in Gregorian calendar (Note 6),
 *   hours, minutes, seconds, fraction (Note 1), and status: +1 = dubious year (Note 5), 0 =
 *   OK, -1 = unacceptable date (Note 6)
 */
export function d2dtf(
  scale: string,
  ndp: number,
  d1: number,
  d2: number,
): [iy: number, im: number, id: number, ihmsf: [number, number, number, number], status: number] {
  let iy1: number, im1: number, id1: number, js: number, iy2: number, im2: number, id2: number
  let fd: number, dat0: number, dat12: number, dat24: number

  // The two-part JD.
  const a1 = d1
  const b1 = d2

  // Provisional calendar date.
  ;[iy1, im1, id1, fd, js] = jd2cal(a1, b1)
  if (js) return unacceptable()

  // Is this a leap second day?
  let leap = false
  if (scale === 'UTC') {
    // TAI-UTC at 0h today.
    ;[dat0, js] = dat(iy1, im1, id1, 0.0)
    if (js < 0) return unacceptable()

    // TAI-UTC at 12h today (to detect drift).
    ;[dat12, js] = dat(iy1, im1, id1, 0.5)
    if (js < 0) return unacceptable()

    // TAI-UTC at 0h tomorrow (to detect jumps).
    ;[iy2, im2, id2, , js] = jd2cal(a1 + 1.5, b1 - fd)
    if (js) return unacceptable()
    ;[dat24, js] = dat(iy2, im2, id2, 0.0)
    if (js < 0) return unacceptable()

    // Any sudden change in TAI-UTC (seconds).
    const dleap = dat24 - (2.0 * dat12 - dat0)

    // If leap second day, scale the fraction of a day into SI.
    leap = Math.abs(dleap) > 0.5
    if (leap) fd += fd * dleap / DAYSEC
  }

  // Provisional time of day.
  const [, ihmsf1] = d2tf(ndp, fd)

  // Has the (rounded) time gone past 24h?
  if (ihmsf1[0] > 23) {
    // Yes.  We probably need tomorrow's calendar date.
    ;[iy2, im2, id2, , js] = jd2cal(a1 + 1.5, b1 - fd)
    if (js) return unacceptable()

    // Is today a leap second day?
    if (!leap) {
      // No.  Use 0h tomorrow.
      iy1 = iy2
      im1 = im2
      id1 = id2
      ihmsf1[0] = 0
      ihmsf1[1] = 0
      ihmsf1[2] = 0
    } else {
      // Yes.  Are we past the leap second itself?
      if (ihmsf1[2] > 0) {
        // Yes.  Use tomorrow but allow for the leap second.
        iy1 = iy2
        im1 = im2
        id1 = id2
        ihmsf1[0] = 0
        ihmsf1[1] = 0
        ihmsf1[2] = 0
      } else {
        // No.  Use 23 59 60... today.
        ihmsf1[0] = 23
        ihmsf1[1] = 59
        ihmsf1[2] = 60
      }

      // If rounding to 10s or coarser always go up to new day.
      if (ndp < 0 && ihmsf1[2] === 60) {
        iy1 = iy2
        im1 = im2
        id1 = id2
        ihmsf1[0] = 0
        ihmsf1[1] = 0
        ihmsf1[2] = 0
      }
    }
  }

  // Results.
  const ihmsf: [number, number, number, number] = [ihmsf1[0], ihmsf1[1], ihmsf1[2], ihmsf1[3]]

  // Status.
  return [iy1, im1, id1, ihmsf, js]
}
