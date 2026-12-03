// ERFA's own tests (t_erfa_c.c, ERFA 2.0.1) for Julian and Besselian epochs.
import { describe, it } from 'vitest'
import { epb, epb2jd, epj, epj2jd } from '../src/index.ts'
import { vvd } from './helpers.ts'

describe('epochs', () => {
  it('epj2jd', () => {
    const [djm0, djm] = epj2jd(1996.8)
    vvd(djm0, 2400000.5, 1e-9, 'eraEpj2jd', 'djm0')
    vvd(djm, 50375.7, 1e-9, 'eraEpj2jd', 'mjd')
  })

  it('epj', () => {
    vvd(epj(2451545, -7392.5), 1979.760438056125941, 1e-12, 'eraEpj', '')
  })

  it('epb2jd', () => {
    const [djm0, djm] = epb2jd(1957.3)
    vvd(djm0, 2400000.5, 1e-9, 'eraEpb2jd', 'djm0')
    vvd(djm, 35948.1915101513, 1e-9, 'eraEpb2jd', 'mjd')
  })

  it('epb', () => {
    vvd(epb(2415019.8135, 30103.18648), 1982.418424159278580, 1e-12, 'eraEpb', '')
  })
})
