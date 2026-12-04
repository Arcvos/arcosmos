// ERFA's own test of getting and setting the leap-second table (t_leap_seconds in
// t_erfa_c_extra.c, ERFA 2.0.1), and what the TypeScript adds: the table is copied both ways.
import { afterEach, describe, expect, it } from 'vitest'
import { dat, dtf2d, getLeapSeconds, setLeapSeconds } from '../src/index.ts'
import type { LeapSecond } from '../src/index.ts'
import { viv, vvd } from './helpers.ts'

afterEach(() => setLeapSeconds())

describe('leap seconds', () => {
  it('t_leap_seconds', () => {
    const fake: LeapSecond[] = [{ iyear: 2050, month: 5, delat: 55.0 }]

    const countInit = getLeapSeconds().length

    setLeapSeconds(fake)
    viv(getLeapSeconds().length, 1, 'eraSetLeapSeconds', 'set')

    setLeapSeconds([])
    viv(getLeapSeconds().length, countInit, 'eraSetLeapSeconds', 'reset')
  })

  it('the built-in table: 42 rows, from 1960 to the leap second of 2016', () => {
    const table = getLeapSeconds()
    expect(table).toHaveLength(42)
    expect(table[0]).toEqual({ iyear: 1960, month: 1, delat: 1.417818 })
    expect(table.at(-1)).toEqual({ iyear: 2017, month: 1, delat: 37.0 })
  })

  it('dat reads the table set, and the built-in one again once reset', () => {
    const table = [...getLeapSeconds(), { iyear: 2027, month: 1, delat: 38.0 }]
    setLeapSeconds(table)
    let [deltat, j] = dat(2027, 1, 1, 0.0)
    vvd(deltat, 38.0, 0.0, 'eraDat', 'set')
    viv(j, 0, 'eraDat', 'set')

    // A day ending in the new leap second lasts 86401 s.
    const [, d2, js] = dtf2d('UTC', 2026, 12, 31, 23, 59, 60.5)
    vvd(d2, 86400.5 / 86401.0, 1e-15, 'eraDtf2d', 'set')
    viv(js, 0, 'eraDtf2d', 'set')

    setLeapSeconds()
    ;[deltat, j] = dat(2027, 1, 1, 0.0)
    vvd(deltat, 37.0, 0.0, 'eraDat', 'reset')
    viv(j, 0, 'eraDat', 'reset')
  })

  it('a year before the first row is before UTC: zero, status 1', () => {
    setLeapSeconds([{ iyear: 1972, month: 1, delat: 10.0 }])
    const [deltat, j] = dat(1971, 6, 1, 0.0)
    vvd(deltat, 0.0, 0.0, 'eraDat', 'deltat')
    viv(j, 1, 'eraDat', 'j')
  })

  it('copies the table both ways', () => {
    const table: LeapSecond[] = [{ iyear: 1972, month: 1, delat: 10.0 }]
    setLeapSeconds(table)
    table[0]!.delat = 99.0
    table.push({ iyear: 1973, month: 1, delat: 11.0 })
    expect(getLeapSeconds()).toEqual([{ iyear: 1972, month: 1, delat: 10.0 }])

    const got = getLeapSeconds()
    got[0]!.delat = 99.0
    expect(getLeapSeconds()[0]!.delat).toBe(10.0)
  })
})
