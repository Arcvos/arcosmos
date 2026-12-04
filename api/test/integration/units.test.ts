// The units the catalogs loaded in the database write, where a table reads its unit from a
// column (the literature and Solar System compilations): each is one the API documents, and
// so one @arcosmos/astronomy reads (test/unit/units.test.ts checks those).
import { afterAll, expect, it } from 'vitest'
import { RECORD_TABLES } from '../../src/v1/measurements.ts'
import { MEASUREMENT_UNITS } from '../../src/v1/schemas.ts'
import { closeDatabase, database, describeWithDatabase } from '../helpers.ts'

describeWithDatabase('units read from a column', () => {
  afterAll(closeDatabase)

  it('are documented, in every table that reads them', async () => {
    const documented = new Set<string>(MEASUREMENT_UNITS)
    const sql = database()
    let tables = 0
    for (const table of RECORD_TABLES) {
      const columns = new Set(table.quantities.flatMap((q) => (q.unit && typeof q.unit === 'object' ? [q.unit.column] : [])))
      for (const column of columns) {
        tables += 1
        const rows = await sql<{ unit: string | null }[]>`
          select distinct ${sql(column)} as unit from ${sql(table.table)}`
        for (const { unit } of rows) {
          if (unit !== null) expect(documented.has(unit), `${table.table}.${column}: ${unit}`).toBe(true)
        }
      }
    }
    expect(tables).toBeGreaterThanOrEqual(2)
  })
})
