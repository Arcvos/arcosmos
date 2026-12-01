import { describe, expect, it } from 'vitest'
import { jsdcBasis, measurementsFrom, recordTable } from '../../src/v1/measurements.ts'

const source = { catalog: 'jsdc', release: '2026-12-01', record: 'V* UY Sct' }

describe('JSDC measurements', () => {
  it('names the spectral type the estimate assumed', () => {
    expect(jsdcBasis({ SpType: 'M4Iae' })).toBe('estimated from photometry, for spectral type M4Iae')
    expect(jsdcBasis({ SpType: '  ' })).toBe('estimated from photometry')
    expect(jsdcBasis({})).toBe('estimated from photometry')
  })

  it('reads the estimate as a quantity of its own, never as a measured diameter, with its chi-square', () => {
    const { spec } = recordTable('jsdc', 'V* UY Sct')!
    expect(spec.rows).toBeUndefined()
    const row = { Name: 'V* UY Sct', SpType: 'M4Iae', LDD: 5.779068, e_LDD: 0.533145, LDDCHI: 0.018682 }
    expect(measurementsFrom(spec, row, source)).toEqual([
      {
        quantity: 'angular_diameter_limb_darkened_estimated', value: 5.779068, unit: 'mas',
        uncertainty: { kind: 'symmetric', value: 0.533145 },
        basis: 'estimated from photometry, for spectral type M4Iae', source,
      },
      { quantity: 'angular_diameter_estimate_chi2', value: 0.018682, unit: null, uncertainty: null, source },
    ])
  })
})
