// Every translated function against pyerfa (ERFA 2.0.1 in C) on seeded random inputs and edge
// cases: fixtures/pyerfa.json, which packages/astronomy/oracle/generate_erfa.py writes. pyerfa
// there was built with MSVC's maths library, and JavaScript's Math functions may differ from
// it in the last place, so numbers agree within a few units in the last place.
import { describe, expect, it } from 'vitest'
import * as erfa from '../src/index.ts'
import fixture from './fixtures/pyerfa.json' with { type: 'json' }

/** Functions whose TypeScript also returns ERFA's status, which pyerfa turns into a warning. */
const WITH_STATUS = new Set(['af2a', 'tf2a'])

type Output = number | string | Output[]

function close(actual: Output, expected: Output, path: string): void {
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual), `${path}: an array`).toBe(true)
    const a = actual as Output[]
    expect(a.length, `${path}: length`).toBe(expected.length)
    expected.forEach((e, i) => close(a[i] as Output, e, `${path}[${i}]`))
  } else if (typeof expected === 'number') {
    const a = actual as number
    const tolerance = Math.max(1e-15, 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(expected)))
    expect(a === expected || Math.abs(a - expected) <= tolerance, `${path}: ${a} vs ${expected}`).toBe(true)
  } else {
    expect(actual, path).toBe(expected)
  }
}

describe('ERFA against pyerfa', () => {
  const functions = new Set(fixture.cases.map((c) => c.function))

  it(`covers ${functions.size} functions in ${fixture.cases.length} cases`, () => {
    expect(fixture.cases.length).toBeGreaterThan(800)
    for (const name of functions) expect(typeof (erfa as Record<string, unknown>)[name], name).toBe('function')
  })

  for (const name of functions) {
    it(name, () => {
      const fn = (erfa as unknown as Record<string, (...args: unknown[]) => Output>)[name]
      if (!fn) throw new Error(`${name} isn't translated`)
      for (const [i, c] of fixture.cases.filter((x) => x.function === name).entries()) {
        const result = fn(...(c.inputs as unknown[]))
        const outputs = c.outputs as Output[]
        const ours: Output[] = WITH_STATUS.has(name)
          ? (result as Output[]).slice(0, outputs.length)
          : outputs.length === 1 ? [result] : (result as Output[])
        close(ours, outputs, `${name} case ${i} ${JSON.stringify(c.inputs)}`)
      }
    })
  }
})
