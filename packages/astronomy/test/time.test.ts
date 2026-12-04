// Times against Astropy: fixtures/astropy-time.json, which oracle/generate_time.py writes.
// Astropy holds a time as two numbers; these are compared to within a nanosecond, and text
// exactly. Astropy's FITS and year-day formats aren't built here, so their cases are skipped.
import { describe, expect, it } from 'vitest'
import { type Time, type TimeFormat, type TimeInput, type TimeScale, q, time } from '../src/index.ts'
import fixture from './fixtures/astropy-time.json' with { type: 'json' }

const NANOSECOND_DAYS = 1e-9 / 86400
const SCALES: readonly TimeScale[] = ['utc', 'tai', 'tt', 'tdb', 'tcg', 'tcb']
const BUILT: ReadonlySet<string> = new Set(['iso', 'isot', 'jd', 'mjd', 'jyear', 'byear', 'unix', 'jyear_str', 'byear_str'])

interface Input {
  readonly format: string
  readonly value: string | number | number[]
  readonly scale: string
}

function make(input: Input): Time {
  const value = (Array.isArray(input.value) ? [input.value[0], input.value[1]] : input.value) as TimeInput
  const format = input.format as TimeFormat
  return time(value, { scale: input.scale as TimeScale, ...(typeof value === 'string' ? {} : { format }) })
}

/** Two two-part dates within a nanosecond of each other. */
function expectSameInstant(actual: Time, expected: { jd1: number; jd2: number }, label: string): void {
  const days = (actual.jd1 - expected.jd1) + (actual.jd2 - expected.jd2)
  expect(Math.abs(days) <= NANOSECOND_DAYS, `${label}: (${actual.jd1}, ${actual.jd2}) vs (${expected.jd1}, ${expected.jd2}), ${days * 86400e9} ns`).toBe(true)
}

describe('time scales against Astropy', () => {
  it(`converts between all six scales (${fixture.scales.length} instants)`, () => {
    for (const entry of fixture.scales) {
      const t = make(entry.input)
      for (const scale of SCALES) {
        const expected = entry[scale]
        const converted = t.to(scale)
        expectSameInstant(converted, expected, `${entry.label} in ${scale}`)
        expect(converted.inFormat('iso', 9).iso, `${entry.label} in ${scale}`).toBe(expected.iso)
      }
    }
  })
})

describe('time formats against Astropy', () => {
  it(`writes every format as Astropy does (${fixture.formats.length} times)`, () => {
    for (const entry of fixture.formats) {
      const t = make(entry.input)
      expectSameInstant(t, entry, entry.label)
      expect(t.jd, `${entry.label} jd`).toBe(entry.jd)
      expect(t.mjd, `${entry.label} mjd`).toBe(entry.mjd)
      expect(t.jyear, `${entry.label} jyear`).toBe(entry.jyear)
      expect(t.byear, `${entry.label} byear`).toBe(entry.byear)
      expect(Math.abs(t.unix - entry.unix) <= 1e-9, `${entry.label} unix: ${t.unix} vs ${entry.unix}`).toBe(true)
      for (let p = 0; p <= 9; p++) {
        expect(t.inFormat('iso', p).iso, `${entry.label} iso ${p}`).toBe(entry.iso[p])
        expect(t.inFormat('isot', p).isot, `${entry.label} isot ${p}`).toBe(entry.isot[p])
        expect(t.inFormat('jyear_str', p).jyearStr, `${entry.label} jyear_str ${p}`).toBe(entry.jyear_str[p])
        expect(t.inFormat('byear_str', p).byearStr, `${entry.label} byear_str ${p}`).toBe(entry.byear_str[p])
      }
    }
  })
})

describe('reading times against Astropy', () => {
  it(`reads what Astropy reads and refuses what it refuses (${fixture.parsing.length} strings)`, () => {
    let checked = 0
    for (const entry of fixture.parsing) {
      const scale = (entry.scale_given ?? undefined) as TimeScale | undefined
      const options = scale ? { scale } : {}
      if ('refused' in entry && entry.refused) {
        expect(() => time(entry.string, options), `"${entry.string}" should be refused`).toThrow()
        checked++
        continue
      }
      if (!BUILT.has(entry.format ?? '')) continue
      const t = time(entry.string, options)
      expect(t.format, `"${entry.string}" format`).toBe(entry.format)
      expect(t.scale, `"${entry.string}" scale`).toBe(entry.scale)
      expectSameInstant(t, { jd1: entry.jd1 ?? NaN, jd2: entry.jd2 ?? NaN }, `"${entry.string}"`)
      checked++
    }
    expect(checked).toBeGreaterThan(100)
  })
})

describe('time arithmetic against Astropy', () => {
  it(`adds and subtracts seconds (${fixture.arithmetic.length} cases)`, () => {
    for (const entry of fixture.arithmetic) {
      const t = make(entry.time)
      const delta = q(entry.sec, 's')
      const result = entry.op === '+' ? t.plus(delta) : t.minus(delta)
      expect(result.scale).toBe(entry.result.scale)
      expectSameInstant(result, entry.result, entry.label)
      expect(result.inFormat('iso', 9).iso, entry.label).toBe(entry.result.iso)
    }
  })

  it(`measures the interval between two times (${fixture.differences.length} pairs)`, () => {
    for (const entry of fixture.differences) {
      const seconds = make(entry.t2).minus(make(entry.t1))
      expect(seconds.unit.toString()).toBe('s')
      const tolerance = Math.max(1e-9, Math.abs(entry.sec) * 1e-15)
      expect(Math.abs(seconds.value - entry.sec) <= tolerance, `${entry.label}: ${seconds.value} vs ${entry.sec}`).toBe(true)
    }
  })
})

describe('times', () => {
  it('keeps TDB − TT, so a round trip through TDB returns the same time', () => {
    const t = time('2024-03-01T12:34:56.789', { scale: 'tt' })
    const back = t.tdb.tt
    expect(back.jd1).toBe(t.jd1)
    expect(back.jd2).toBe(t.jd2)
  })

  it('refuses a duration with an uncertainty, which a time can\'t carry', () => {
    expect(() => time('J2000').plus(q(1, 's', { sigma: 0.1 }))).toThrow(/uncertainty/)
  })

  it('makes a time from a JavaScript Date', () => {
    const t = time(new Date(Date.UTC(2000, 0, 1, 12)))
    expect(t.scale).toBe('utc')
    expect(t.isot).toBe('2000-01-01T12:00:00.000')
    expect(t.toDate().getTime()).toBe(Date.UTC(2000, 0, 1, 12))
  })
})
