// Translated from ERFA 2.0.1 eraDatini, with the table eraSetLeapSeconds sets and
// eraGetLeapSeconds reads (erfadatextra.c, not derived from SOFA); see LICENSE.
//
// Internal: the leap-second table in use. dat reads it through datini; leap-seconds.ts gets
// and sets it. Kept apart from both so that dat and leap-seconds.ts don't import each other.
// Not exported from the package, except the LeapSecond type.

/**
 * A row of a leap-second table (eraLEAPSECOND): from the start of month `month` of year
 * `iyear`, TAI-UTC is `delat` seconds. Before 1972, dat adds a drift to the first rows.
 */
export type LeapSecond = { iyear: number; month: number; delat: number }

// The table in use and its number of entries. NDAT <= 0 means the built-in table, which
// datini installs on dat's next call.
let changes: readonly LeapSecond[] = []
let NDAT = -1

/**
 * eraSetLeapSeconds: use this table. A count <= 0 causes a reset of the table to the
 * built-in version. No sanity checks are performed.
 */
export function setTable(leapseconds: readonly LeapSecond[], count: number): void {
  changes = leapseconds
  NDAT = count
}

/** The table in use and its number of entries, as eraGetLeapSeconds reads them. */
export function getTable(): [NDAT: number, leapseconds: readonly LeapSecond[]] {
  return [NDAT, changes]
}

/**
 * Get the leap second table, initializing it to the built-in version if necessary. For dat
 * only.
 *
 * @param builtin the built-in table
 * @param nBuiltin its number of entries
 * @returns [NDAT, leapseconds]: the number of entries, and the table in use
 */
export function datini(
  builtin: readonly LeapSecond[],
  nBuiltin: number,
): [NDAT: number, leapseconds: readonly LeapSecond[]] {
  if (NDAT <= 0) {
    setTable(builtin, nBuiltin)
  }
  return [NDAT, changes]
}
