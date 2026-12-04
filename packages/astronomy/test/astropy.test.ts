// Checks units and quantities against Astropy: fixtures/astropy.json, which oracle/generate.py
// writes (see oracle/README.md). Factors agree to a few parts in 10^16: Astropy's own carry
// rounding in their last digits (1 erg is 1.0000000000000001e-7 J there).
import { describe, expect, it } from 'vitest'
import {
  BASE_UNITS, GRAVITATIONAL_CONSTANT, NOMINAL_EARTH_GM, NOMINAL_JUPITER_GM, NOMINAL_SOLAR_GM, type Quantity,
  SPEED_OF_LIGHT, type Unit, UnitConversionError, q, unit,
} from '../src/index.ts'
import fixture from './fixtures/astropy.json' with { type: 'json' }
import { expectClose } from './helpers.ts'

/** The same size expressed in SI base units, as Astropy's `.si` does. */
function siUnit(u: Unit): Unit {
  return unit(BASE_UNITS.flatMap((base, i) => (u.dims[i] ? [`${base}^${u.dims[i]}`] : [])).join(' '))
}

describe('units against Astropy', () => {
  it(`gives each unit's size in SI (${fixture.units.length} units)`, () => {
    for (const entry of fixture.units) {
      if (entry.si_factor === null) continue
      const u = unit(entry.unit)
      expectClose(u.to(siUnit(u)), entry.si_factor, `${entry.unit} in SI`)
    }
  })

  it('names each kind as Astropy does', () => {
    for (const entry of fixture.units) {
      const kind = unit(entry.unit).kind
      const names = entry.physical_type.split('/')
      if (entry.unit === 'mag') expect(kind).toBe('magnitude')
      else if (entry.unit === 'dex') expect(kind).toBe('dex')
      else if (entry.unit.startsWith('log10(')) expect(names.map((name) => `log(${name})`), entry.unit).toContain(kind)
      else if (entry.physical_type === 'unknown') expect(kind, entry.unit).toBe('m^3 kg^-1 s^-2')
      else expect(names, entry.unit).toContain(kind)
    }
  })

  it(`converts as Astropy does (${fixture.conversions.length} pairs)`, () => {
    expect(fixture.conversions.length).toBeGreaterThan(400)
    for (const { from, to, factor } of fixture.conversions) {
      expectClose(unit(from).to(unit(to)), factor, `${from} to ${to}`)
    }
  })

  it('refuses the conversions Astropy refuses', () => {
    for (const { from, to } of fixture.incompatible) {
      expect(() => unit(from).to(unit(to)), `${from} to ${to}`).toThrow(UnitConversionError)
    }
  })

  it('converts magnitudes and dex as Astropy does', () => {
    for (const { from, to, value, expected } of fixture.log_conversions) {
      expectClose(q(value, from).to(to).value, expected, `${value} ${from} to ${to}`, { absolute: 1e-13 })
    }
  })

  it(`converts between log10 of a unit and the unit as Astropy does, each end of an error too (${fixture.log_linear.length} cases)`, () => {
    for (const c of fixture.log_linear) {
      const label = `${c.value} ± ${c.sigma} ${c.from} to ${c.to}`
      const converted = q(c.value, c.from, { sigma: c.sigma }).to(c.to)
      expectClose(converted.value, c.expected, label, { relative: 1e-14, absolute: 1e-13 })
      const u = converted.uncertainty
      expect(u?.kind, label).toBe('asymmetric')
      if (u?.kind !== 'asymmetric' || u.plus === null || u.minus === null) throw new Error(label)
      expectClose(u.plus, c.plus, `${label}, plus`, { relative: 1e-13, absolute: 1e-13 })
      expectClose(u.minus, c.minus, `${label}, minus`, { relative: 1e-13, absolute: 1e-13 })
    }
  })

  it('refuses log10 of one kind to a unit of another, as Astropy does', () => {
    for (const { from, to } of fixture.log_linear_incompatible) {
      expect(() => q(1, from).to(to), `${from} to ${to}`).toThrow(UnitConversionError)
    }
  })
})

describe('uncertainties against the uncertainties package', () => {
  it(`propagates to first order (${fixture.propagation.length} cases)`, () => {
    for (const c of fixture.propagation) {
      const a = q(c.a.value, c.a.unit, { sigma: c.a.sigma })
      let result: Quantity
      if (c.op === 'pow') {
        if (c.exponent === undefined) throw new Error('pow without an exponent')
        result = a.pow(c.exponent)
      } else {
        if (c.b === undefined) throw new Error(`${c.op} without b`)
        const b = q(c.b.value, c.b.unit, { sigma: c.b.sigma })
        result = c.op === 'plus' ? a.plus(b)
          : c.op === 'minus' ? a.minus(b)
          : c.op === 'times' ? a.times(b)
          : c.op === 'div' ? a.div(b)
          : (() => { throw new Error(`unknown op ${c.op}`) })()
      }
      const label = `${c.op} ${JSON.stringify(c.a)} ${c.b ? JSON.stringify(c.b) : c.exponent}`
      const converted = result.to(c.result_unit)
      expectClose(converted.value, c.value, `${label}: value`, { relative: 1e-13 })
      expectClose(converted.sigma ?? NaN, c.sigma, `${label}: sigma`, { relative: 1e-12 })
    }
  })
})

describe('constants against Astropy', () => {
  // Each constant Astropy lists, as this library gives it. A new one in the fixture fails
  // here until it is added.
  const ours: Record<string, () => number> = {
    c: () => SPEED_OF_LIGHT,
    G: () => GRAVITATIONAL_CONSTANT.value,
    au: () => unit('au').to(unit('m')),
    pc: () => unit('pc').to(unit('m')),
    R_sun: () => unit('R_sun').to(unit('m')),
    M_sun: () => unit('M_sun').to(unit('kg')),
    L_sun: () => unit('L_sun').to(unit('W')),
    GM_sun: () => NOMINAL_SOLAR_GM,
    R_earth: () => unit('R_earth').to(unit('m')),
    M_earth: () => unit('M_earth').to(unit('kg')),
    GM_earth: () => NOMINAL_EARTH_GM,
    R_jup: () => unit('R_jup').to(unit('m')),
    M_jup: () => unit('M_jup').to(unit('kg')),
    GM_jup: () => NOMINAL_JUPITER_GM,
    yr: () => unit('yr').to(unit('s')),
    ly: () => unit('ly').to(unit('m')),
  }

  it('has every constant Astropy has, with the same value', () => {
    expect(Object.keys(ours).sort()).toEqual(Object.keys(fixture.constants).sort())
    for (const [name, constant] of Object.entries(fixture.constants)) {
      expectClose(ours[name]!(), constant.value, name)
    }
    expect(GRAVITATIONAL_CONSTANT.sigma).toBe(fixture.constants.G.sigma)
  })
})
