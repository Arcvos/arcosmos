import { describe, expect, it } from 'vitest'
import {
  type AsymmetricUncertainty, QuantityParseError, UncertaintyError, UnitConversionError, UnitParseError, fromMeasurement, parseQuantity, q, unit,
} from '../src/index.ts'

const PC_PER_LY = unit('ly').to(unit('pc'))

describe('converting a quantity', () => {
  it('carries a symmetric sigma', () => {
    const d = q(10, 'ly', { sigma: 1 }).to('pc')
    expect(d.value).toBe(10 * PC_PER_LY)
    expect(d.sigma).toBe(PC_PER_LY)
    expect(d.unit.toString()).toBe('pc')
  })

  it('carries asymmetric errors, percentiles and a limit', () => {
    const k = unit('M_jup').to(unit('M_earth'))
    const m = q(1, 'M_jup', { uncertainty: { kind: 'asymmetric', plus: 0.2, minus: -0.1 }, limit: 'upper' }).to('M_earth')
    expect(m.uncertainty).toEqual({ kind: 'asymmetric', plus: 0.2 * k, minus: -0.1 * k })
    expect(m.limit).toBe('upper')
    const p = q(5, 'Gyr', { uncertainty: { kind: 'percentiles', p16: 4, p84: 7 } }).to('Myr')
    expect(p.uncertainty).toEqual({ kind: 'percentiles', p16: 4000, p84: 7000 })
  })

  it('swaps plus and minus, and upper and lower, where the conversion reverses order', () => {
    const m = q(1, 'mag', { uncertainty: { kind: 'asymmetric', plus: 0.2, minus: -0.1 }, limit: 'upper' }).to('dex')
    expect(m.value).toBeCloseTo(-0.4, 15)
    expect(m.uncertainty).toEqual({ kind: 'asymmetric', plus: -0.4 * -0.1, minus: -0.4 * 0.2 })
    expect(m.limit).toBe('lower')
    const n = q(2, 'pc', { uncertainty: { kind: 'percentiles', p16: 1.5, p84: 3 } }).negate()
    expect(n.uncertainty).toEqual({ kind: 'percentiles', p16: -3, p84: -1.5 })
  })

  it('shifts log10 of a unit by the log of the factor', () => {
    expect(q(0, 'log10(L_sun)').to('log10(W)').value).toBeCloseTo(Math.log10(3.828e26), 13)
    expect(q(4.437, 'log10(cm/s^2)', { sigma: 0.01 }).to('log10(m/s^2)').sigma).toBeCloseTo(0.01, 15)
  })

  it('refuses another kind', () => {
    expect(() => q(1, 'pc').to('s' as 'pc')).toThrow(UnitConversionError)
    expect(() => q(1, 'log10(L_sun)').to('m' as 'L_sun')).toThrow(UnitConversionError)
    expect(() => q(1, 'mag').to('W' as '')).toThrow(UnitConversionError)
    expect(() => q(1, 'L_sun').to('mag' as 'log10(L_sun)')).toThrow(UnitConversionError)
  })
})

describe('between log10 of a unit and the unit', () => {
  it('converts each end of a symmetric error, which becomes asymmetric', () => {
    const lum = q(5.25, 'log10(L_sun)', { sigma: 0.1 }).to('L_sun')
    expect(lum.value).toBeCloseTo(10 ** 5.25, 8)
    expect(lum.uncertainty?.kind).toBe('asymmetric')
    const u = lum.uncertainty as AsymmetricUncertainty
    expect(u.plus).toBeCloseTo(10 ** 5.35 - 10 ** 5.25, 7)
    expect(u.minus).toBeCloseTo(10 ** 5.15 - 10 ** 5.25, 7)
    // The larger side is wider than first order (L ln 10 sigma) gives.
    expect(lum.symmetrized('larger').sigma).toBeGreaterThan(10 ** 5.25 * Math.LN10 * 0.1)
  })

  it('converts asymmetric errors and percentiles end by end, and keeps a limit', () => {
    const asym = q(5.25, 'log10(L_sun)', { uncertainty: { kind: 'asymmetric', plus: 0.09, minus: null } }).to('L_sun')
    const a = asym.uncertainty as AsymmetricUncertainty
    expect(a.plus).toBeCloseTo(10 ** 5.34 - 10 ** 5.25, 7)
    expect(a.minus).toBeNull()
    const pct = q(2, 'L_sun', { uncertainty: { kind: 'percentiles', p16: 1, p84: 4 }, limit: 'upper' }).to('log10(L_sun)')
    expect(pct.value).toBeCloseTo(Math.log10(2), 15)
    expect(pct.uncertainty).toEqual({ kind: 'percentiles', p16: 0, p84: Math.log10(4) })
    expect(pct.limit).toBe('upper')
  })

  it('swaps the sides through magnitudes, which run the other way', () => {
    const ratio = q(2.5, 'mag', { sigma: 0.25, limit: 'lower' }).to('')
    expect(ratio.value).toBeCloseTo(0.1, 15)
    const u = ratio.uncertainty as AsymmetricUncertainty
    expect(u.plus).toBeCloseTo(10 ** (-0.4 * 2.25) - 0.1, 15)
    expect(u.minus).toBeCloseTo(10 ** (-0.4 * 2.75) - 0.1, 15)
    expect(ratio.limit).toBe('upper')
    expect(q(0.1, '').to('mag').value).toBeCloseTo(2.5, 14)
  })

  it('goes there and back', () => {
    const back = q(4.437, 'log10(cm/s^2)', { sigma: 0.02 }).to('m/s^2').to('log10(cm/s^2)')
    expect(back.value).toBeCloseTo(4.437, 13)
    const u = back.uncertainty as AsymmetricUncertainty
    expect(u.plus).toBeCloseTo(0.02, 13)
    expect(u.minus).toBeCloseTo(-0.02, 13)
  })

  it('keeps an exact value exact, and an unknown error unknown', () => {
    expect(q(1, 'log10(L_sun)', { sigma: 0 }).to('L_sun').uncertainty).toEqual({ kind: 'symmetric', value: 0 })
    expect(q(1, 'log10(L_sun)').to('L_sun').uncertainty).toBeNull()
  })

  it('refuses a value or an end of its error with no logarithm', () => {
    expect(() => q(0, 'L_sun').to('log10(L_sun)')).toThrow(RangeError)
    expect(() => q(-2, 'L_sun').to('log10(L_sun)')).toThrow(/no logarithm/)
    expect(() => q(2, 'L_sun', { sigma: 3 }).to('log10(L_sun)')).toThrow(UncertaintyError)
    expect(() => q(2, 'L_sun', { uncertainty: { kind: 'percentiles', p16: -1, p84: 3 } }).to('log10(L_sun)')).toThrow(UncertaintyError)
  })
})

describe('arithmetic', () => {
  it('adds in the first quantity\'s unit, sigmas in quadrature', () => {
    const sum = q(1, 'pc', { sigma: 0.3 }).plus(q(1, 'ly', { sigma: 0.4 }))
    expect(sum.unit.toString()).toBe('pc')
    expect(sum.value).toBe(1 + PC_PER_LY)
    expect(sum.sigma).toBe(Math.hypot(0.3, 0.4 * PC_PER_LY))
  })

  it('treats a missing sigma as unknown, and sigma 0 as exact', () => {
    expect(q(1, 'pc').plus(q(1, 'pc', { sigma: 0.1 })).sigma).toBeNull()
    expect(q(2, 'pc', { sigma: 0 }).times(q(3, 'pc', { sigma: 0.1 })).sigma).toBeCloseTo(0.2, 15)
  })

  it('scales by a number exactly, whatever the uncertainty', () => {
    const m = q(1, 'M_jup', { uncertainty: { kind: 'asymmetric', plus: 0.2, minus: null }, limit: 'upper' })
    expect(m.times(2).uncertainty).toEqual({ kind: 'asymmetric', plus: 0.4, minus: null })
    expect(m.times(-1).limit).toBe('lower')
    expect(m.div(4).value).toBe(0.25)
    expect(() => m.div(0)).toThrow(RangeError)
  })

  it('multiplies, divides and raises units with the values', () => {
    const v = q(10, 'km').div(q(2, 's'))
    expect(v.unit.toString()).toBe('km/s')
    expect(v.as('speed').to('m/s').value).toBe(5000)
    expect(q(3, 'pc').pow(2).unit.toString()).toBe('pc^2')
    expect(() => v.as('length')).toThrow(/speed, not length/)
  })

  it('subtracts magnitudes into a color, and dex from dex', () => {
    const color = q(5.0, 'mag', { sigma: 0.03 }).minus(q(4.2, 'mag', { sigma: 0.04 }))
    expect(color.value).toBeCloseTo(0.8, 15)
    expect(color.sigma).toBeCloseTo(0.05, 15)
    expect(q(1, 'mag').plus(q(1, 'dex')).value).toBeCloseTo(1 - 2.5, 15)
    expect(() => q(1, 'log10(L_sun)').plus(q(1, 'log10(L_sun)'))).toThrow(/isn't built yet/)
    expect(() => q(1, 'mag').times(2)).toThrow(/logarithmic/)
  })

  it('adds a log quantity whose unit holds a ratio at that ratio', () => {
    const k = Math.log10(unit('R_sun').to(unit('R_earth')))
    expect(q(1, 'dex').plus(q(1, 'log10(R_sun/R_earth)').as('dex')).value).toBeCloseTo(2 + k, 13)
    expect(q(0, 'mag').plus(q(0, 'log10(R_sun/R_earth)').as('dex')).value).toBeCloseTo(-2.5 * k, 13)
  })

  it('refuses to compare a magnitude with a dex, and to divide by a non-finite number', () => {
    expect(() => q(1, 'mag').compare(q(1, 'dex') as never)).toThrow(UnitConversionError)
    expect(() => q(1, 'pc', { sigma: 0.1 }).div(Infinity)).toThrow(RangeError)
  })

  it('refuses asymmetric errors, percentiles and limits until symmetrized', () => {
    const asym = q(1, 'R_sun', { uncertainty: { kind: 'asymmetric', plus: 0.3, minus: -0.1 } })
    expect(() => asym.plus(asym)).toThrow(UncertaintyError)
    expect(() => asym.times(asym)).toThrow(/symmetrized/)
    expect(asym.symmetrized().sigma).toBe(0.3)
    expect(asym.symmetrized('mean').sigma).toBeCloseTo(0.2, 15)
    const limit = q(5, 'M_jup', { limit: 'upper' })
    expect(() => limit.plus(limit)).toThrow(/upper limit/)
    const pct = q(5, 'Gyr', { uncertainty: { kind: 'percentiles', p16: 4, p84: 7 } })
    expect(pct.symmetrized().sigma).toBe(2)
    expect(q(1, 'pc', { uncertainty: { kind: 'asymmetric', plus: 0.1, minus: null } }).symmetrized().uncertainty).toBeNull()
  })

  it('compares quantities in different units', () => {
    expect(q(1, 'pc').compare(q(1, 'ly'))).toBe(1)
    expect(q(1, 'ly').compare(q(1, 'pc'))).toBe(-1)
    expect(q(1, 'km').compare(q(1000, 'm'))).toBe(0)
  })
})

describe('checking what a quantity holds', () => {
  it('refuses a value or an uncertainty that isn\'t one', () => {
    expect(() => q(Number.NaN, 'pc')).toThrow(RangeError)
    expect(() => q(1, 'pc', { sigma: -1 })).toThrow(/sigma/)
    expect(() => q(1, 'pc', { uncertainty: { kind: 'asymmetric', plus: -1, minus: null } })).toThrow(/plus/)
    expect(() => q(1, 'pc', { uncertainty: { kind: 'asymmetric', plus: 1, minus: 1 } })).toThrow(/minus/)
    expect(() => q(1, 'pc', { uncertainty: { kind: 'percentiles', p16: 2, p84: 1 } })).toThrow(/p16/)
    expect(() => q(1, 'pc', { sigma: 1, uncertainty: null })).toThrow(TypeError)
  })
})

describe('the API\'s measurements', () => {
  it('reads a measurement and writes it back in the same shape', () => {
    const parallax = {
      quantity: 'parallax', value: 768.0665, unit: 'mas', uncertainty: { kind: 'symmetric' as const, value: 0.0499 },
      source: { catalog: 'gaia-dr3' },
    }
    const p = fromMeasurement(parallax)
    expect(p.kind).toBe('angle')
    expect(p.sigma).toBe(0.0499)
    expect(p.toJSON()).toEqual({ value: 768.0665, unit: 'mas', uncertainty: { kind: 'symmetric', value: 0.0499 } })
    const mass = { value: 1.07, unit: 'M_jup', uncertainty: { kind: 'asymmetric' as const, plus: 0.1, minus: -0.05 }, limit: 'upper' as const }
    expect(fromMeasurement(fromMeasurement(mass).toJSON()).toJSON()).toEqual(mass)
    expect(fromMeasurement({ value: 0.3, unit: null }).toJSON()).toEqual({ value: 0.3, unit: null, uncertainty: null })
  })

  it('refuses a label', () => {
    expect(() => fromMeasurement({ value: 'M5.5Ve', unit: null })).toThrow(/label/)
  })
})

describe('an error ellipse', () => {
  // SIMBAD's proper motion of Proxima Centauri in right ascension, as the API gives it.
  const pmRa = {
    quantity: 'proper_motion_ra', value: -3781.741, unit: 'mas/yr',
    uncertainty: { kind: 'error_ellipse' as const, major: 1.5, minor: 1.2, angle_deg: 90, unit: 'mas/yr' },
    source: { catalog: 'simbad' },
  }

  it('is read from a measurement and written back in the same shape', () => {
    const pm = fromMeasurement(pmRa)
    expect(pm.kind).toBe('angular speed')
    expect(pm.uncertainty).toEqual({ kind: 'error_ellipse', major: 1.5, minor: 1.2, angle_deg: 90 })
    expect(pm.sigma).toBeNull()
    expect(pm.toJSON()).toEqual({ value: -3781.741, unit: 'mas/yr', uncertainty: pmRa.uncertainty })
    expect(fromMeasurement(pm.toJSON()).toJSON()).toEqual(pm.toJSON())
    expect(pm.toString()).toBe('-3781.741 (error ellipse 1.5 × 1.2 at 90 deg) mas/yr')
  })

  it('takes its axes into the value\'s unit, and keeps unknown parts unknown', () => {
    const pm = fromMeasurement({ ...pmRa, uncertainty: { ...pmRa.uncertainty, major: 0.0015, minor: null, unit: 'arcsec/yr' } })
    expect(pm.uncertainty).toEqual({ kind: 'error_ellipse', major: 0.0015 * unit('arcsec/yr').to(unit('mas/yr')), minor: null, angle_deg: 90 })
    expect(() => fromMeasurement({ ...pmRa, uncertainty: { ...pmRa.uncertainty, unit: 'km/s' } })).toThrow(UnitConversionError)
  })

  it('follows a change of unit, its angle kept', () => {
    const pm = fromMeasurement(pmRa).to('arcsec/yr')
    expect(pm.value).toBeCloseTo(-3.781741, 15)
    expect(pm.uncertainty).toEqual({ kind: 'error_ellipse', major: 1.5 * 0.001, minor: 1.2 * 0.001, angle_deg: 90 })
    expect(pm.toJSON().uncertainty).toEqual({ kind: 'error_ellipse', major: 1.5 * 0.001, minor: 1.2 * 0.001, angle_deg: 90, unit: 'arcsec/yr' })
  })

  it('refuses scaling, arithmetic and symmetrizing, which would distort it', () => {
    const pm = fromMeasurement(pmRa)
    expect(() => pm.times(2)).toThrow(/error ellipse/)
    expect(() => pm.negate()).toThrow(UncertaintyError)
    expect(() => pm.plus(q(1, 'mas/yr', { sigma: 0.1 }))).toThrow(/error ellipse/)
    expect(() => pm.times(q(10, 'yr'))).toThrow(UncertaintyError)
    expect(() => pm.symmetrized()).toThrow(/error ellipse/)
  })

  it('is checked like the other forms', () => {
    const ellipse = (major: number, angle = 0) => ({ kind: 'error_ellipse' as const, major, minor: 1, angle_deg: angle })
    expect(q(1, 'mas', { uncertainty: ellipse(2, 45) }).uncertainty).toEqual(ellipse(2, 45))
    expect(() => q(1, 'mas', { uncertainty: ellipse(-1) })).toThrow(/axis/)
    expect(() => q(1, 'mas', { uncertainty: ellipse(1, Number.NaN) })).toThrow(/angle/)
    expect(() => q(1, 'mag', { uncertainty: ellipse(1) })).toThrow(/logarithmic/)
  })
})

describe('reading and writing quantities as text', () => {
  it('reads a number, an optional sigma and a unit', () => {
    expect(parseQuantity('10 ly').toJSON()).toEqual({ value: 10, unit: 'ly', uncertainty: null })
    expect(parseQuantity('3.2pc').value).toBe(3.2)
    expect(parseQuantity('-1.46 mag').value).toBe(-1.46)
    expect(parseQuantity('1e3 pc').value).toBe(1000)
    expect(parseQuantity('1.2 ± 0.1 mas').sigma).toBe(0.1)
    expect(parseQuantity('1.2 +/- 0.1 mas').sigma).toBe(0.1)
    expect(parseQuantity('0.5').kind).toBe('dimensionless')
    expect(() => parseQuantity('ten ly')).toThrow(QuantityParseError)
    expect(() => parseQuantity('10 furlong')).toThrow(UnitParseError)
    expect(() => parseQuantity('10 1 pc')).toThrow(UnitParseError)
  })

  it('writes the value, the uncertainty, any limit and the unit', () => {
    expect(String(q(1.2, 'mas', { sigma: 0.1 }))).toBe('1.2 ± 0.1 mas')
    expect(String(q(0.5, 'M_jup', { uncertainty: { kind: 'asymmetric', plus: 0.2, minus: -0.1 } }))).toBe('0.5 +0.2 -0.1 M_jup')
    expect(String(q(3, 'M_earth', { limit: 'upper' }))).toBe('< 3 M_earth')
    expect(String(q(0.5, ''))).toBe('0.5')
  })
})
