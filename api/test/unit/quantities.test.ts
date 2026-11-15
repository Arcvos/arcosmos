import { describe, expect, it } from 'vitest'
import {
  ANGLE, DISTANCE, INSOLATION, MAGNITUDE, PC_PER_LY, PERIOD, PLANET_MASS, PLANET_RADIUS, TEMPERATURE,
  parseDistance, parseQuantity,
} from '../../src/v1/quantities.ts'

describe('quantities', () => {
  it('converts light years to parsecs with the IAU constants', () => {
    // 1 ly = 9460730472580800 m; 1 pc = 648000/pi au, 1 au = 149597870700 m.
    expect(PC_PER_LY).toBeCloseTo(0.30660139378, 10)
    expect(parseDistance('10 ly')).toEqual({ value: 10, unit: 'ly', pc: 10 * PC_PER_LY })
    expect(parseDistance('3.2pc')).toEqual({ value: 3.2, unit: 'pc', pc: 3.2 })
    expect(parseDistance(' .5 pc ')?.pc).toBe(0.5)
  })

  it('rejects a bare number, an unknown unit, a sign, or the wrong case', () => {
    for (const text of ['10', '10 au', '-1 pc', '10 LY', '1e3 pc', '']) {
      expect(parseDistance(text), text).toBeNull()
    }
  })

  it('accepts signed magnitudes only where the dimension allows a sign', () => {
    expect(parseQuantity(MAGNITUDE, '-1.46 mag')?.canonical).toBe(-1.46)
    expect(parseQuantity(MAGNITUDE, '+6 mag')?.canonical).toBe(6)
    expect(parseQuantity(DISTANCE, '+6 pc')).toBeNull()
  })

  it('converts angles to degrees', () => {
    expect(parseQuantity(ANGLE, '30 arcsec')?.canonical).toBeCloseTo(30 / 3600, 15)
    expect(parseQuantity(ANGLE, '2 arcmin')?.canonical).toBeCloseTo(2 / 60, 15)
    expect(parseQuantity(ANGLE, '1 deg')?.canonical).toBe(1)
  })

  it('converts planetary units with the IAU 2015 nominal values', () => {
    // R_jup/R_earth = 71492/6378.1; M_jup/M_earth as a GM ratio.
    expect(parseQuantity(PLANET_RADIUS, '1 R_jup')?.canonical).toBeCloseTo(11.20898, 5)
    expect(parseQuantity(PLANET_MASS, '1 M_jup')?.canonical).toBeCloseTo(317.8284, 3)
    expect(parseQuantity(PERIOD, '1 yr')?.canonical).toBe(365.25)
    expect(parseQuantity(PERIOD, '12 h')?.canonical).toBe(0.5)
  })

  it('uses patterns with no regex flags, which the OpenAPI document copies as is', () => {
    for (const dim of [DISTANCE, PLANET_RADIUS, PLANET_MASS, PERIOD, TEMPERATURE, INSOLATION, MAGNITUDE, ANGLE]) {
      expect(dim.pattern.flags, dim.canonical).toBe('')
    }
  })
})
