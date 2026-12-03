// ERFA's test helpers (t_erfa_c.c): vvd checks a double within a tolerance, viv an integer.
import { expect } from 'vitest'

/** ERFA's vvd: val within dval of valok. */
export function vvd(val: number, valok: number, dval: number, func: string, test: string): void {
  const a = val - valok
  const ok = a === 0.0 || Math.abs(a) <= Math.abs(dval)
  expect(ok, `${func} ${test}: want ${valok} got ${val} (tolerance ${dval})`).toBe(true)
}

/** ERFA's viv: an integer result. */
export function viv(ival: number, ivalok: number, func: string, test: string): void {
  expect(ival, `${func} ${test}`).toBe(ivalok)
}
