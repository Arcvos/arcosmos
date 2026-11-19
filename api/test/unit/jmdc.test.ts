import { describe, expect, it } from 'vitest'
import { jmdcBasis, measurementsFrom, recordTable } from '../../src/v1/measurements.ts'

const source = { catalog: 'jmdc', release: '2026-11-19', record: 'HD39801' }

describe('JMDC measurements', () => {
  it('writes the method out and reads a bare band as microns, as the ReadMe documents', () => {
    expect(jmdcBasis({ Method: 1, Band: 'K' })).toBe('optical interferometry, K')
    expect(jmdcBasis({ Method: 2, Band: '2.2' })).toBe('lunar occultation, 2.2 µm')
    expect(jmdcBasis({ Method: 1, Band: '8-13' })).toBe('optical interferometry, 8-13 µm')
    expect(jmdcBasis({ Method: 3, Band: '4430A' })).toBe('intensity interferometry, 4430A')
    expect(jmdcBasis({ Method: 1, Band: null })).toBe('optical interferometry')
    expect(jmdcBasis({ Method: 9, Band: null })).toBeNull()
  })

  it('reads both diameters of a row, sharing its one error, with the note and reference', () => {
    const { spec } = recordTable('jmdc', 'HD39801')!
    expect(spec.rows).toBe('all')
    const row = {
      ID1: 'HD39801', UDdiam: 41.01, LDdiam: 42.28, e_LDdiam: 0.41, Band: 'K', Method: 1,
      Notes: 'Fully Darkened value', BibCode: '2014A&A...572A..17M',
    }
    expect(measurementsFrom(spec, row, source)).toEqual([
      {
        quantity: 'angular_diameter_limb_darkened', value: 42.28, unit: 'mas',
        uncertainty: { kind: 'symmetric', value: 0.41 }, basis: 'optical interferometry, K',
        note: 'Fully Darkened value',
        reference: { bibcode: '2014A&A...572A..17M', url: 'https://ui.adsabs.harvard.edu/abs/2014A%26A...572A..17M' },
        source,
      },
      {
        quantity: 'angular_diameter_uniform_disk', value: 41.01, unit: 'mas',
        uncertainty: { kind: 'symmetric', value: 0.41 }, basis: 'optical interferometry, K',
        note: 'Fully Darkened value',
        reference: { bibcode: '2014A&A...572A..17M', url: 'https://ui.adsabs.harvard.edu/abs/2014A%26A...572A..17M' },
        source,
      },
    ])
  })

  it('leaves out what a row lacks: no limb-darkened value, no error, a bibcode of dots', () => {
    const { spec } = recordTable('jmdc', 'HD39801')!
    const row = { UDdiam: 34, LDdiam: null, e_LDdiam: null, Band: '', Method: 1, Notes: '', BibCode: '...................' }
    expect(measurementsFrom(spec, row, source)).toEqual([{
      quantity: 'angular_diameter_uniform_disk', value: 34, unit: 'mas', uncertainty: null,
      basis: 'optical interferometry', source,
    }])
  })
})
