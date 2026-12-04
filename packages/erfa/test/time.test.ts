// ERFA's own tests (t_erfa_c.c, ERFA 2.0.1) for calendars, time scales, Earth rotation and
// sidereal time.
import { describe, it } from 'vitest'
import {
  cal2jd,
  d2dtf,
  dat,
  dtdb,
  dtf2d,
  era00,
  gmst06,
  jd2cal,
  jdcalf,
  taitt,
  taiut1,
  taiutc,
  tcbtdb,
  tcgtt,
  tdbtcb,
  tdbtt,
  tttai,
  tttcg,
  tttdb,
  ttut1,
  ut1tai,
  ut1tt,
  ut1utc,
  utctai,
  utcut1,
} from '../src/index.ts'
import { viv, vvd } from './helpers.ts'

describe('calendars', () => {
  it('cal2jd', () => {
    const [djm0, djm, j] = cal2jd(2003, 6, 1)
    vvd(djm0, 2400000.5, 0.0, 'eraCal2jd', 'djm0')
    vvd(djm, 52791.0, 0.0, 'eraCal2jd', 'djm')
    viv(j, 0, 'eraCal2jd', 'j')
  })

  it('jd2cal', () => {
    const dj1 = 2400000.5
    const dj2 = 50123.9999
    const [iy, im, id, fd, j] = jd2cal(dj1, dj2)
    viv(iy, 1996, 'eraJd2cal', 'y')
    viv(im, 2, 'eraJd2cal', 'm')
    viv(id, 10, 'eraJd2cal', 'd')
    vvd(fd, 0.9999, 1e-7, 'eraJd2cal', 'fd')
    viv(j, 0, 'eraJd2cal', 'j')
  })

  it('jdcalf', () => {
    const dj1 = 2400000.5
    const dj2 = 50123.9999
    const [iydmf, j] = jdcalf(4, dj1, dj2)
    viv(iydmf[0], 1996, 'eraJdcalf', 'y')
    viv(iydmf[1], 2, 'eraJdcalf', 'm')
    viv(iydmf[2], 10, 'eraJdcalf', 'd')
    viv(iydmf[3], 9999, 'eraJdcalf', 'f')
    viv(j, 0, 'eraJdcalf', 'j')
  })

  it('dat', () => {
    let [deltat, j] = dat(2003, 6, 1, 0.0)
    vvd(deltat, 32.0, 0.0, 'eraDat', 'd1')
    viv(j, 0, 'eraDat', 'j1')

    ;[deltat, j] = dat(2008, 1, 17, 0.0)
    vvd(deltat, 33.0, 0.0, 'eraDat', 'd2')
    viv(j, 0, 'eraDat', 'j2')

    ;[deltat, j] = dat(2017, 9, 1, 0.0)
    vvd(deltat, 37.0, 0.0, 'eraDat', 'd3')
    viv(j, 0, 'eraDat', 'j3')
  })

  it('dtf2d', () => {
    const [u1, u2, j] = dtf2d('UTC', 1994, 6, 30, 23, 59, 60.13599)
    vvd(u1 + u2, 2449534.49999, 1e-6, 'eraDtf2d', 'u')
    viv(j, 0, 'eraDtf2d', 'j')
  })

  it('d2dtf', () => {
    const [iy, im, id, ihmsf, j] = d2dtf('UTC', 5, 2400000.5, 49533.99999)
    viv(iy, 1994, 'eraD2dtf', 'y')
    viv(im, 6, 'eraD2dtf', 'mo')
    viv(id, 30, 'eraD2dtf', 'd')
    viv(ihmsf[0], 23, 'eraD2dtf', 'h')
    viv(ihmsf[1], 59, 'eraD2dtf', 'm')
    viv(ihmsf[2], 60, 'eraD2dtf', 's')
    viv(ihmsf[3], 13599, 'eraD2dtf', 'f')
    viv(j, 0, 'eraD2dtf', 'j')
  })
})

describe('time scales', () => {
  it('utctai', () => {
    const [u1, u2, j] = utctai(2453750.5, 0.892100694)
    vvd(u1, 2453750.5, 1e-6, 'eraUtctai', 'u1')
    vvd(u2, 0.8924826384444444444, 1e-12, 'eraUtctai', 'u2')
    viv(j, 0, 'eraUtctai', 'j')
  })

  it('taiutc', () => {
    const [u1, u2, j] = taiutc(2453750.5, 0.892482639)
    vvd(u1, 2453750.5, 1e-6, 'eraTaiutc', 'u1')
    vvd(u2, 0.8921006945555555556, 1e-12, 'eraTaiutc', 'u2')
    viv(j, 0, 'eraTaiutc', 'j')
  })

  it('taitt', () => {
    const [t1, t2, j] = taitt(2453750.5, 0.892482639)
    vvd(t1, 2453750.5, 1e-6, 'eraTaitt', 't1')
    vvd(t2, 0.892855139, 1e-12, 'eraTaitt', 't2')
    viv(j, 0, 'eraTaitt', 'j')
  })

  it('tttai', () => {
    const [a1, a2, j] = tttai(2453750.5, 0.892482639)
    vvd(a1, 2453750.5, 1e-6, 'eraTttai', 'a1')
    vvd(a2, 0.892110139, 1e-12, 'eraTttai', 'a2')
    viv(j, 0, 'eraTttai', 'j')
  })

  it('tttdb', () => {
    const [b1, b2, j] = tttdb(2453750.5, 0.892855139, -0.000201)
    vvd(b1, 2453750.5, 1e-6, 'eraTttdb', 'b1')
    vvd(b2, 0.8928551366736111111, 1e-12, 'eraTttdb', 'b2')
    viv(j, 0, 'eraTttdb', 'j')
  })

  it('tdbtt', () => {
    const [t1, t2, j] = tdbtt(2453750.5, 0.892855137, -0.000201)
    vvd(t1, 2453750.5, 1e-6, 'eraTdbtt', 't1')
    vvd(t2, 0.8928551393263888889, 1e-12, 'eraTdbtt', 't2')
    viv(j, 0, 'eraTdbtt', 'j')
  })

  it('dtdb', () => {
    const d = dtdb(2448939.5, 0.123, 0.76543, 5.0123, 5525.242, 3190.0)
    vvd(d, -0.1280368005936998991e-2, 1e-15, 'eraDtdb', '')
  })

  it('tttcg', () => {
    const [g1, g2, j] = tttcg(2453750.5, 0.892482639)
    vvd(g1, 2453750.5, 1e-6, 'eraTttcg', 'g1')
    vvd(g2, 0.8924900312508587113, 1e-12, 'eraTttcg', 'g2')
    viv(j, 0, 'eraTttcg', 'j')
  })

  it('tcgtt', () => {
    const [t1, t2, j] = tcgtt(2453750.5, 0.892862531)
    vvd(t1, 2453750.5, 1e-6, 'eraTcgtt', 't1')
    vvd(t2, 0.8928551387488816828, 1e-12, 'eraTcgtt', 't2')
    viv(j, 0, 'eraTcgtt', 'j')
  })

  it('tdbtcb', () => {
    const [b1, b2, j] = tdbtcb(2453750.5, 0.892855137)
    vvd(b1, 2453750.5, 1e-6, 'eraTdbtcb', 'b1')
    vvd(b2, 0.8930195997253656716, 1e-12, 'eraTdbtcb', 'b2')
    viv(j, 0, 'eraTdbtcb', 'j')
  })

  it('tcbtdb', () => {
    const [b1, b2, j] = tcbtdb(2453750.5, 0.893019599)
    vvd(b1, 2453750.5, 1e-6, 'eraTcbtdb', 'b1')
    vvd(b2, 0.8928551362746343397, 1e-12, 'eraTcbtdb', 'b2')
    viv(j, 0, 'eraTcbtdb', 'j')
  })

  it('utcut1', () => {
    const [u1, u2, j] = utcut1(2453750.5, 0.892100694, 0.3341)
    vvd(u1, 2453750.5, 1e-6, 'eraUtcut1', 'u1')
    vvd(u2, 0.8921045608981481481, 1e-12, 'eraUtcut1', 'u2')
    viv(j, 0, 'eraUtcut1', 'j')
  })

  it('ut1utc', () => {
    const [u1, u2, j] = ut1utc(2453750.5, 0.892104561, 0.3341)
    vvd(u1, 2453750.5, 1e-6, 'eraUt1utc', 'u1')
    vvd(u2, 0.8921006941018518519, 1e-12, 'eraUt1utc', 'u2')
    viv(j, 0, 'eraUt1utc', 'j')
  })

  it('taiut1', () => {
    const [u1, u2, j] = taiut1(2453750.5, 0.892482639, -32.6659)
    vvd(u1, 2453750.5, 1e-6, 'eraTaiut1', 'u1')
    vvd(u2, 0.8921045614537037037, 1e-12, 'eraTaiut1', 'u2')
    viv(j, 0, 'eraTaiut1', 'j')
  })

  it('ut1tai', () => {
    const [a1, a2, j] = ut1tai(2453750.5, 0.892104561, -32.6659)
    vvd(a1, 2453750.5, 1e-6, 'eraUt1tai', 'a1')
    vvd(a2, 0.8924826385462962963, 1e-12, 'eraUt1tai', 'a2')
    viv(j, 0, 'eraUt1tai', 'j')
  })

  it('ut1tt', () => {
    const [t1, t2, j] = ut1tt(2453750.5, 0.892104561, 64.8499)
    vvd(t1, 2453750.5, 1e-6, 'eraUt1tt', 't1')
    vvd(t2, 0.8928551385462962963, 1e-12, 'eraUt1tt', 't2')
    viv(j, 0, 'eraUt1tt', 'j')
  })

  it('ttut1', () => {
    const [u1, u2, j] = ttut1(2453750.5, 0.892855139, 64.8499)
    vvd(u1, 2453750.5, 1e-6, 'eraTtut1', 'u1')
    vvd(u2, 0.8921045614537037037, 1e-12, 'eraTtut1', 'u2')
    viv(j, 0, 'eraTtut1', 'j')
  })
})

describe('Earth rotation and sidereal time', () => {
  it('era00', () => {
    vvd(era00(2400000.5, 54388.0), 0.4022837240028158102, 1e-12, 'eraEra00', '')
  })

  it('gmst06', () => {
    const theta = gmst06(2400000.5, 53736.0, 2400000.5, 53736.0)
    vvd(theta, 1.754174971870091203, 1e-12, 'eraGmst06', '')
  })
})
