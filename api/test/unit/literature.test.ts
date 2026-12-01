import { describe, expect, it } from 'vitest'
import { measurementsFrom, recordTable } from '../../src/v1/measurements.ts'

const source = { catalog: 'literature', release: '2026-12-01-700a20ae', record: 'V* VY CMa' }
const reference = {
  bibcode: '2012A&A...540L..12W',
  url: 'https://ui.adsabs.harvard.edu/abs/2012A%26A...540L..12W',
}

describe('literature compilation measurements', () => {
  const { spec } = recordTable('literature', 'V* VY CMa')!

  it('reads every row of a star, each naming its quantity and unit', () => {
    expect(spec.rows).toBe('all')
    const row = {
      star: 'V* VY CMa', quantity: 'angular_diameter_limb_darkened', value: 11.3, error: 0.3,
      error_plus: null, error_minus: null, unit: 'mas', basis: 'Rosseland-mean photospheric diameter',
      bibcode: '2012A&A...540L..12W', note: 'May be an upper limit.',
    }
    expect(measurementsFrom(spec, row, source)).toEqual([{
      quantity: 'angular_diameter_limb_darkened', value: 11.3, unit: 'mas',
      uncertainty: { kind: 'symmetric', value: 0.3 }, basis: 'Rosseland-mean photospheric diameter',
      note: 'May be an upper limit.', reference, source,
    }])
  })

  it('gives two positive sides as an asymmetric error, the lower one negative, and no error as null', () => {
    const row = {
      star: 'V* VY CMa', quantity: 'distance', value: 1.17, error: null, error_plus: 0.08,
      error_minus: 0.07, unit: 'kpc', basis: 'mean of two maser parallaxes',
      bibcode: '2012A&A...540L..12W', note: null,
    }
    const [m] = measurementsFrom(spec, row, source)
    expect(m).toMatchObject({ quantity: 'distance', unit: 'kpc', uncertainty: { kind: 'asymmetric', plus: 0.08, minus: -0.07 } })
    const [bare] = measurementsFrom(spec, { ...row, error_plus: null, error_minus: null }, source)
    expect(bare.uncertainty).toBeNull()
  })
})
