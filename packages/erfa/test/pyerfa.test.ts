// Every translated function against pyerfa (ERFA 2.0.1 in C) on seeded random inputs and edge
// cases: fixtures/pyerfa.json, which packages/astronomy/oracle/generate_erfa.py writes. pyerfa
// there was built with MSVC's maths library, and JavaScript's Math functions may differ from
// it in the last place, so numbers agree within a few units in the last place.
import { afterEach, describe, expect, it } from 'vitest'
import * as erfa from '../src/index.ts'
import fixture from './fixtures/pyerfa.json' with { type: 'json' }

/** Functions whose TypeScript also returns ERFA's status, which pyerfa turns into a warning. */
const WITH_STATUS = new Set([
  'af2a', 'tf2a',
  'dat', 'cal2jd', 'jd2cal', 'jdcalf', 'dtf2d', 'd2dtf', 'utctai', 'taiutc', 'utcut1', 'ut1utc',
  'taitt', 'tttai', 'tttcg', 'tcgtt', 'tdbtcb', 'tcbtdb', 'tttdb', 'tdbtt', 'taiut1', 'ut1tai',
  'ut1tt', 'ttut1',
])

type Output = number | string | Output[]

/**
 * A case: outputs null where C leaves them unset (an error status), and status, ERFA's own,
 * for the calendar and time-scale functions.
 */
interface Case {
  function: string
  inputs: unknown[]
  outputs: Output[] | null
  status?: number
}

const cases = fixture.cases as unknown as Case[]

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

/** Calls the function and checks its outputs and status against pyerfa's. */
function replay(c: Case, path: string): void {
  const fn = (erfa as unknown as Record<string, (...args: unknown[]) => Output>)[c.function]
  if (!fn) throw new Error(`${c.function} isn't translated`)
  const result = fn(...c.inputs)
  if (c.status !== undefined) {
    expect(WITH_STATUS.has(c.function), `${c.function} is in WITH_STATUS`).toBe(true)
    expect((result as Output[]).at(-1), `${path}: status`).toBe(c.status)
  }
  if (c.outputs === null) return
  const ours: Output[] = WITH_STATUS.has(c.function)
    ? (result as Output[]).slice(0, c.outputs.length)
    : c.outputs.length === 1 ? [result] : (result as Output[])
  close(ours, c.outputs, path)
}

const toTable = (rows: number[][]): erfa.LeapSecond[] =>
  rows.map(([iyear, month, delat]) => ({ iyear: iyear!, month: month!, delat: delat! }))

describe('ERFA against pyerfa', () => {
  const functions = new Set(cases.map((c) => c.function))

  it(`covers ${functions.size} functions in ${cases.length} cases`, () => {
    expect(cases.length).toBeGreaterThan(1600)
    for (const name of functions) expect(typeof (erfa as Record<string, unknown>)[name], name).toBe('function')
  })

  for (const name of functions) {
    it(name, () => {
      for (const [i, c] of cases.filter((x) => x.function === name).entries()) {
        replay(c, `${name} case ${i} ${JSON.stringify(c.inputs)}`)
      }
    })
  }
})

describe("ERFA's leap-second table against pyerfa's", () => {
  afterEach(() => erfa.setLeapSeconds())

  it('the built-in table is the one pyerfa reads', () => {
    expect(erfa.getLeapSeconds()).toEqual(toTable(fixture.leap_seconds.built_in))
  })

  it('a replaced table gives what it gives pyerfa', () => {
    const { table, cases: replaced } = fixture.leap_seconds.replaced
    erfa.setLeapSeconds(toTable(table))
    expect(erfa.getLeapSeconds()).toEqual(toTable(table))
    for (const [i, c] of (replaced as unknown as Case[]).entries()) {
      replay(c, `${c.function} with the table replaced, case ${i} ${JSON.stringify(c.inputs)}`)
    }
  })
})
