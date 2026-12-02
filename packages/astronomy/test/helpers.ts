import { expect } from 'vitest'

/**
 * Expects two numbers to agree within `relative` of the larger (default 2e-15, a few units in
 * the last place) or within `absolute`. Unlike toBe, -0 equals 0.
 */
export function expectClose(
  actual: number, expected: number, label: string, { relative = 2e-15, absolute = 0 } = {},
): void {
  const tolerance = Math.max(absolute, relative * Math.max(Math.abs(actual), Math.abs(expected)))
  const ok = actual === expected || Math.abs(actual - expected) <= tolerance
  expect(ok, `${label}: ${actual} vs ${expected} (tolerance ${tolerance})`).toBe(true)
}
