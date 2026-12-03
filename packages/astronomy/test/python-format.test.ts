// formatAngle writes numbers as Python's format does, as Astropy's to_string uses it. These are
// Python's own outputs ('{:.Nf}' and '{:g}'), checked by hand in CPython 3.13.
import { describe, expect, it } from 'vitest'
import { pythonFixed, pythonG } from '../src/angles.ts'

describe('Python number formatting', () => {
  it('rounds an exact tie to even, as Python does and toFixed doesn\'t', () => {
    expect(pythonFixed(2.5, 0)).toBe('2')
    expect(pythonFixed(3.5, 0)).toBe('4')
    expect(pythonFixed(0.5, 0)).toBe('0')
    expect(pythonFixed(1.5, 0)).toBe('2')
    expect(pythonFixed(0.125, 2)).toBe('0.12')
    expect(pythonFixed(0.375, 2)).toBe('0.38')
    expect(pythonFixed(0.25, 1)).toBe('0.2')
    expect(pythonFixed(-2.5, 0)).toBe('-2')
  })

  it('rounds a value that only looks like a tie by its true binary value', () => {
    // 2.675 is 2.67499999999999982236431605997495353221893310546875 in binary.
    expect(pythonFixed(2.675, 2)).toBe('2.67')
    expect(pythonFixed(59.95, 1)).toBe('60.0')
  })

  it('keeps the sign of negative zero', () => {
    expect(pythonFixed(-0, 0)).toBe('-0')
    expect(pythonFixed(-0.001, 2)).toBe('-0.00')
  })

  it('writes {:g} with six significant digits and Python\'s exponents', () => {
    expect(pythonG(0)).toBe('0')
    expect(pythonG(-0)).toBe('-0')
    expect(pythonG(1.5)).toBe('1.5')
    expect(pythonG(100)).toBe('100')
    expect(pythonG(0.0001)).toBe('0.0001')
    expect(pythonG(0.00001)).toBe('1e-05')
    expect(pythonG(2.5e-5)).toBe('2.5e-05')
    expect(pythonG(123456)).toBe('123456')
    expect(pythonG(1234567)).toBe('1.23457e+06')
    expect(pythonG(187.6900001)).toBe('187.69')
  })
})
