// Translated from ERFA 2.0.1 eraGetLeapSeconds and eraSetLeapSeconds (erfadatextra.c, not
// derived from SOFA); see LICENSE. pyerfa uses these to load newer leap seconds
// (erfa.leap_seconds), as Astropy does from the IERS.
import { dat } from './dat.ts'
import { getTable, setTable } from './datini.ts'
import type { LeapSecond } from './datini.ts'

/**
 * Get the current leap second table: the one dat uses, as a copy.
 *
 * Each row is a year, a month and TAI minus UTC in seconds from the start of that month.
 * The built-in table (dat's) starts with the 14 expressions of 1960 to 1968, to which dat
 * adds a drift, and ends with the leap second of 2016 December 31 (37 s from 2017 January).
 *
 * In C, the table is initialized by calling eraDat if no call has yet, and -1 is returned if
 * that fails, which can't happen with the built-in table.
 *
 * @returns the rows in use, copied: changing them changes nothing
 */
export function getLeapSeconds(): LeapSecond[] {
  if (getTable()[0] <= 0) {
    dat(2000, 1, 1, 0.0)
  }
  const [NDAT, changes] = getTable()
  return changes.slice(0, NDAT).map(({ iyear, month, delat }) => ({ iyear, month, delat }))
}

/**
 * Set the current leap second table: dat, and everything that calls it, uses it from the
 * next call.
 *
 * Notes:
 * 1. No sanity checks are performed, as in ERFA. The rows must be in date order, each the
 *    start of a month. dat applies its pre-1972 drift to the first 14 rows whatever they
 *    hold, and treats years before the first row's as before UTC, so a new table should
 *    keep the built-in table's rows and add to them (pyerfa's leap_seconds.update does).
 * 2. An empty table, or none, causes a reset of the table to the built-in version.
 * 3. The rows are copied: changing them afterwards changes nothing.
 *
 * @param leapseconds rows of year, month, TAI minus UTC (seconds)
 */
export function setLeapSeconds(leapseconds: readonly LeapSecond[] = []): void {
  setTable(
    leapseconds.map(({ iyear, month, delat }) => ({ iyear, month, delat })),
    leapseconds.length,
  )
}
