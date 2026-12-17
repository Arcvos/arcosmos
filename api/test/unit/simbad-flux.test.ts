// SIMBAD's magnitudes (its flux table), read as a companion of an object's SIMBAD record.
// The rows are real ones from a sample harvest (Harvard's mirror, 2026-12-04).
import { describe, expect, it } from 'vitest'
import type { Sql } from '../../src/db.ts'
import {
  inRankOrder, measurementsFrom, readCompanionsOf, recordTable, SIMBAD_BANDS, simbadSystem,
} from '../../src/v1/measurements.ts'

const source = { catalog: 'simbad', release: '2026-12-01', record: '1575544' }
const simbad = recordTable('simbad', '1575544')!.spec
const flux = simbad.companions![0]!

const row = (filter: string, value: number, err: number | null, system: string | null, bibcode: string) =>
  ({ oidref: 1575544, filter, flux: value, flux_err: err, system, qual: 'C', bibcode })

describe('SIMBAD magnitudes', () => {
  it('are a companion of every SIMBAD record, a row per band', () => {
    expect(flux.table).toBe('simbad.flux')
    expect(flux.key).toBe('oidref')
    expect(flux.rows).toBe('all')
  })

  it('read each band as magnitude_<band>, with its error, quality and reference, and the system as basis', () => {
    expect(measurementsFrom(flux, row('V', 3.44, 0.03, 'V', '2007ApJS..173..185G'), source)).toEqual([{
      quantity: 'magnitude_v', value: 3.44, unit: 'mag', uncertainty: { kind: 'symmetric', value: 0.03 },
      basis: 'Vega', quality: 'C',
      reference: expect.objectContaining({ bibcode: '2007ApJS..173..185G' }), source,
    }])
    expect(measurementsFrom(flux, row('K', 0.984, 0.017, 'A', '2006AJ....131.1163S'), source)[0])
      .toMatchObject({ quantity: 'magnitude_k', basis: 'AB' })
  })

  it('give no basis where SIMBAD names no system, and no uncertainty where it gives no error', () => {
    const [j] = measurementsFrom(flux, row('J', 5.357, null, null, '2003yCat.2246....0C'), source)
    expect(j).toMatchObject({ quantity: 'magnitude_j', value: 5.357, uncertainty: null })
    expect(j).not.toHaveProperty('basis')
    expect(simbadSystem({ system: '  ' })).toBeNull()
    // A system SIMBAD adds later is passed on as written rather than dropped.
    expect(simbadSystem({ system: 'X' })).toBe('X')
  })

  it('read nothing from a band outside the eight', () => {
    expect(measurementsFrom(flux, row('G', 12.1, 0.003, 'V', '2020yCat.1350....0G'), source)).toEqual([])
    expect(flux.quantities.map((q) => q.quantity)).toEqual(SIMBAD_BANDS.map((b) => `magnitude_${b.toLowerCase()}`))
  })

  it('come in band order, U to K, not alphabetical', () => {
    const rows = ['B', 'H', 'I', 'J', 'K', 'R', 'U', 'V', 'G'].map((filter) => ({ filter }))
    expect(inRankOrder(rows, flux.rank!).map((r) => r.filter)).toEqual(['U', 'B', 'V', 'R', 'I', 'J', 'H', 'K', 'G'])
  })
})

describe('companion tables', () => {
  /** A stand-in client whose record query fails with this error. */
  const failing = (error: unknown) => ((first: unknown) =>
    Array.isArray(first) && first.join('').includes('select') ? Promise.reject(error) : {}) as unknown as Sql

  it('have no rows while their table is missing, as SIMBAD\'s magnitudes before their first harvest', async () => {
    const missing = Object.assign(new Error('relation "simbad.flux" does not exist'), { code: '42P01' })
    expect(await readCompanionsOf(failing(missing), simbad, ['1575544', '1'])).toEqual([
      { spec: flux, rows: new Map([['1575544', []], ['1', []]]) },
    ])
  })

  it('pass any other failure on', async () => {
    const down = Object.assign(new Error('terminating connection'), { code: '57P01' })
    await expect(readCompanionsOf(failing(down), simbad, ['1575544'])).rejects.toBe(down)
  })
})
