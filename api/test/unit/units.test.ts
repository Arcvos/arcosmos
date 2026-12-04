// The units the API writes are @arcosmos/astronomy's: every one it documents parses there,
// and every catalog writes only those. A unit added to a catalog without being documented
// here, or one the package reads differently, fails.
import { parseUnit } from '@arcosmos/astronomy'
import { describe, expect, it } from 'vitest'
import { gaiaDr4Measurements, gaiaMeasurements } from '../../src/v1/gaia-objects.ts'
import { gaiaLookup } from '../../src/v1/gaia-sources.ts'
import { RECORD_TABLES, type RecordTable } from '../../src/v1/measurements.ts'
import { MEASUREMENT_UNITS } from '../../src/v1/schemas.ts'
import { SOLUTION_TABLES } from '../../src/v1/solutions.ts'
import { DR4_ONLY, PROXIMA_DR4, PROXIMA_SOURCE, UNNAMED_SOURCE, fixtureBucket } from '../gaia-fixture.ts'

const documented = new Set<string>(MEASUREMENT_UNITS)

/** The units a record table writes as literals (a unit read from a column is checked where it's loaded). */
function literalUnits(table: RecordTable): string[] {
  return [table, ...(table.companions ?? [])].flatMap((t) => t.quantities.flatMap((q) => [
    ...(typeof q.unit === 'string' ? [q.unit] : []),
    ...(q.uncertainty?.kind === 'error_ellipse' ? [q.uncertainty.unit] : []),
  ]))
}

describe('units', () => {
  it('parse in @arcosmos/astronomy, every one the API documents', () => {
    for (const unit of MEASUREMENT_UNITS) expect(() => parseUnit(unit), unit).not.toThrow()
  })

  it('are documented, every one a catalog\'s record table writes', () => {
    for (const table of [...RECORD_TABLES, ...SOLUTION_TABLES]) {
      for (const unit of literalUnits(table)) expect(documented.has(unit), `${table.table}: ${unit}`).toBe(true)
    }
  })

  it('are documented, every one Gaia DR3 and DR4 measurements are written in', async () => {
    const lookup = gaiaLookup(fixtureBucket({ dr4: true }))
    const source = { catalog: 'gaia', release: 'test', record: '1' }
    const measured = [
      ...(await Promise.all([PROXIMA_SOURCE, UNNAMED_SOURCE].map(async (id) => gaiaMeasurements((await lookup.dr3(id))!, source)))),
      ...(await Promise.all([PROXIMA_DR4, DR4_ONLY].map(async (id) => gaiaDr4Measurements((await lookup.dr4(id))!, source)))),
    ].flat()
    expect(measured.length).toBeGreaterThan(20)
    for (const m of measured) {
      if (m.unit !== null) expect(documented.has(m.unit), `${m.quantity}: ${m.unit}`).toBe(true)
      if (m.uncertainty?.kind === 'error_ellipse') expect(documented.has(m.uncertainty.unit)).toBe(true)
    }
  })
})
