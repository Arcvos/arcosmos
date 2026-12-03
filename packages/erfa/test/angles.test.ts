// ERFA's own tests (t_erfa_c.c, ERFA 2.0.1) for sexagesimal angles and times.
import { describe, it } from 'vitest'
import { a2af, a2tf, af2a, d2tf, tf2a } from '../src/index.ts'
import { viv, vvd } from './helpers.ts'

/** A sign as C's viv compares it: its character code. */
const code = (s: string): number => s.charCodeAt(0)

describe('decomposing into fields', () => {
  it('a2af', () => {
    const [s, idmsf] = a2af(4, 2.345)
    viv(code(s), code('+'), 'eraA2af', 's')
    viv(idmsf[0], 134, 'eraA2af', '0')
    viv(idmsf[1], 21, 'eraA2af', '1')
    viv(idmsf[2], 30, 'eraA2af', '2')
    viv(idmsf[3], 9706, 'eraA2af', '3')
  })

  it('a2tf', () => {
    const [s, ihmsf] = a2tf(4, -3.01234)
    viv(code(s), code('-'), 'eraA2tf', 's')
    viv(ihmsf[0], 11, 'eraA2tf', '0')
    viv(ihmsf[1], 30, 'eraA2tf', '1')
    viv(ihmsf[2], 22, 'eraA2tf', '2')
    viv(ihmsf[3], 6484, 'eraA2tf', '3')
  })

  it('d2tf', () => {
    const [s, ihmsf] = d2tf(4, -0.987654321)
    viv(code(s), code('-'), 'eraD2tf', 's')
    viv(ihmsf[0], 23, 'eraD2tf', '0')
    viv(ihmsf[1], 42, 'eraD2tf', '1')
    viv(ihmsf[2], 13, 'eraD2tf', '2')
    viv(ihmsf[3], 3333, 'eraD2tf', '3')
  })
})

describe('composing from fields', () => {
  it('af2a', () => {
    const [a, j] = af2a('-', 45, 13, 27.2)
    vvd(a, -0.7893115794313644842, 1e-12, 'eraAf2a', 'a')
    viv(j, 0, 'eraAf2a', 'j')
  })

  it('tf2a', () => {
    const [a, j] = tf2a('+', 4, 58, 20.2)
    vvd(a, 1.301739278189537429, 1e-12, 'eraTf2a', 'a')
    viv(j, 0, 'eraTf2a', 'j')
  })
})
