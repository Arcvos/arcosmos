// ERFA's own tests (t_erfa_c.c, ERFA 2.0.1) for angles, spherical coordinates and vectors.
import { describe, it } from 'vitest'
import {
  anp,
  anpm,
  c2s,
  cp,
  cr,
  ir,
  pap,
  pas,
  pdp,
  pm,
  pmp,
  pn,
  ppp,
  pxp,
  rx,
  rxp,
  rxr,
  ry,
  rz,
  s2c,
  sepp,
  seps,
  sxp,
  tr,
  trxp,
  zp,
  zr,
  type Mat3,
} from '../src/index.ts'
import { vvd } from './helpers.ts'

/** The r-matrix most of ERFA's matrix tests start from. */
const R: Mat3 = [
  [2.0, 3.0, 2.0],
  [3.0, 2.0, 3.0],
  [3.0, 4.0, 5.0],
]

describe('angles and spherical coordinates', () => {
  it('anp', () => {
    vvd(anp(-0.1), 6.183185307179586477, 1e-12, 'eraAnp', '')
  })

  it('anpm', () => {
    vvd(anpm(-4.0), 2.283185307179586477, 1e-12, 'eraAnpm', '')
  })

  it('s2c', () => {
    const c = s2c(3.0123, -0.999)
    vvd(c[0], -0.5366267667260523906, 1e-12, 'eraS2c', '1')
    vvd(c[1], 0.0697711109765145365, 1e-12, 'eraS2c', '2')
    vvd(c[2], -0.8409302618566214041, 1e-12, 'eraS2c', '3')
  })

  it('c2s', () => {
    const [theta, phi] = c2s([100.0, -50.0, 25.0])
    vvd(theta, -0.4636476090008061162, 1e-14, 'eraC2s', 'theta')
    vvd(phi, 0.2199879773954594463, 1e-14, 'eraC2s', 'phi')
  })

  it('sepp', () => {
    vvd(sepp([1.0, 0.1, 0.2], [-3.0, 1e-3, 0.2]), 2.860391919024660768, 1e-12, 'eraSepp', '')
  })

  it('seps', () => {
    vvd(seps(1.0, 0.1, 0.2, -3.0), 2.346722016996998842, 1e-14, 'eraSeps', '')
  })

  it('pap', () => {
    const theta = pap([1.0, 0.1, 0.2], [-3.0, 1e-3, 0.2])
    vvd(theta, 0.3671514267841113674, 1e-12, 'eraPap', '')
  })

  it('pas', () => {
    const theta = pas(1.0, 0.1, 0.2, -1.0)
    vvd(theta, -2.724544922932270424, 1e-12, 'eraPas', '')
  })
})

describe('p-vectors', () => {
  it('zp', () => {
    // ERFA's test zeroes [0.3, 1.2, -2.5]; zp takes no argument.
    const p = zp()
    vvd(p[0], 0.0, 0.0, 'eraZp', '1')
    vvd(p[1], 0.0, 0.0, 'eraZp', '2')
    vvd(p[2], 0.0, 0.0, 'eraZp', '3')
  })

  it('cp', () => {
    const c = cp([0.3, 1.2, -2.5])
    vvd(c[0], 0.3, 0.0, 'eraCp', '1')
    vvd(c[1], 1.2, 0.0, 'eraCp', '2')
    vvd(c[2], -2.5, 0.0, 'eraCp', '3')
  })

  it('ppp', () => {
    const apb = ppp([2.0, 2.0, 3.0], [1.0, 3.0, 4.0])
    vvd(apb[0], 3.0, 1e-12, 'eraPpp', '0')
    vvd(apb[1], 5.0, 1e-12, 'eraPpp', '1')
    vvd(apb[2], 7.0, 1e-12, 'eraPpp', '2')
  })

  it('pmp', () => {
    const amb = pmp([2.0, 2.0, 3.0], [1.0, 3.0, 4.0])
    vvd(amb[0], 1.0, 1e-12, 'eraPmp', '0')
    vvd(amb[1], -1.0, 1e-12, 'eraPmp', '1')
    vvd(amb[2], -1.0, 1e-12, 'eraPmp', '2')
  })

  it('sxp', () => {
    const sp = sxp(2.0, [0.3, 1.2, -2.5])
    vvd(sp[0], 0.6, 0.0, 'eraSxp', '1')
    vvd(sp[1], 2.4, 0.0, 'eraSxp', '2')
    vvd(sp[2], -5.0, 0.0, 'eraSxp', '3')
  })

  it('pdp', () => {
    vvd(pdp([2.0, 2.0, 3.0], [1.0, 3.0, 4.0]), 20, 1e-12, 'eraPdp', '')
  })

  it('pxp', () => {
    const axb = pxp([2.0, 2.0, 3.0], [1.0, 3.0, 4.0])
    vvd(axb[0], -1.0, 1e-12, 'eraPxp', '1')
    vvd(axb[1], -5.0, 1e-12, 'eraPxp', '2')
    vvd(axb[2], 4.0, 1e-12, 'eraPxp', '3')
  })

  it('pm', () => {
    vvd(pm([0.3, 1.2, -2.5]), 2.789265136196270604, 1e-12, 'eraPm', '')
  })

  it('pn', () => {
    const [r, u] = pn([0.3, 1.2, -2.5])
    vvd(r, 2.789265136196270604, 1e-12, 'eraPn', 'r')
    vvd(u[0], 0.1075552109073112058, 1e-12, 'eraPn', 'u1')
    vvd(u[1], 0.4302208436292448232, 1e-12, 'eraPn', 'u2')
    vvd(u[2], -0.8962934242275933816, 1e-12, 'eraPn', 'u3')
  })
})

describe('r-matrices', () => {
  it('ir', () => {
    // ERFA's test sets r first; ir takes no argument.
    const r = ir()
    vvd(r[0][0], 1.0, 0.0, 'eraIr', '11')
    vvd(r[0][1], 0.0, 0.0, 'eraIr', '12')
    vvd(r[0][2], 0.0, 0.0, 'eraIr', '13')
    vvd(r[1][0], 0.0, 0.0, 'eraIr', '21')
    vvd(r[1][1], 1.0, 0.0, 'eraIr', '22')
    vvd(r[1][2], 0.0, 0.0, 'eraIr', '23')
    vvd(r[2][0], 0.0, 0.0, 'eraIr', '31')
    vvd(r[2][1], 0.0, 0.0, 'eraIr', '32')
    vvd(r[2][2], 1.0, 0.0, 'eraIr', '33')
  })

  it('zr', () => {
    // ERFA's test sets r first; zr takes no argument.
    const r = zr()
    vvd(r[0][0], 0.0, 0.0, 'eraZr', '00')
    vvd(r[1][0], 0.0, 0.0, 'eraZr', '01')
    vvd(r[2][0], 0.0, 0.0, 'eraZr', '02')
    vvd(r[0][1], 0.0, 0.0, 'eraZr', '10')
    vvd(r[1][1], 0.0, 0.0, 'eraZr', '11')
    vvd(r[2][1], 0.0, 0.0, 'eraZr', '12')
    vvd(r[0][2], 0.0, 0.0, 'eraZr', '20')
    vvd(r[1][2], 0.0, 0.0, 'eraZr', '21')
    vvd(r[2][2], 0.0, 0.0, 'eraZr', '22')
  })

  it('cr', () => {
    const c = cr(R)
    vvd(c[0][0], 2.0, 0.0, 'eraCr', '11')
    vvd(c[0][1], 3.0, 0.0, 'eraCr', '12')
    vvd(c[0][2], 2.0, 0.0, 'eraCr', '13')
    vvd(c[1][0], 3.0, 0.0, 'eraCr', '21')
    vvd(c[1][1], 2.0, 0.0, 'eraCr', '22')
    vvd(c[1][2], 3.0, 0.0, 'eraCr', '23')
    vvd(c[2][0], 3.0, 0.0, 'eraCr', '31')
    vvd(c[2][1], 4.0, 0.0, 'eraCr', '32')
    vvd(c[2][2], 5.0, 0.0, 'eraCr', '33')
  })

  it('tr', () => {
    const rt = tr(R)
    vvd(rt[0][0], 2.0, 0.0, 'eraTr', '11')
    vvd(rt[0][1], 3.0, 0.0, 'eraTr', '12')
    vvd(rt[0][2], 3.0, 0.0, 'eraTr', '13')
    vvd(rt[1][0], 3.0, 0.0, 'eraTr', '21')
    vvd(rt[1][1], 2.0, 0.0, 'eraTr', '22')
    vvd(rt[1][2], 4.0, 0.0, 'eraTr', '23')
    vvd(rt[2][0], 2.0, 0.0, 'eraTr', '31')
    vvd(rt[2][1], 3.0, 0.0, 'eraTr', '32')
    vvd(rt[2][2], 5.0, 0.0, 'eraTr', '33')
  })

  it('rx', () => {
    const r = rx(0.3456789, R)
    vvd(r[0][0], 2.0, 0.0, 'eraRx', '11')
    vvd(r[0][1], 3.0, 0.0, 'eraRx', '12')
    vvd(r[0][2], 2.0, 0.0, 'eraRx', '13')
    vvd(r[1][0], 3.839043388235612460, 1e-12, 'eraRx', '21')
    vvd(r[1][1], 3.237033249594111899, 1e-12, 'eraRx', '22')
    vvd(r[1][2], 4.516714379005982719, 1e-12, 'eraRx', '23')
    vvd(r[2][0], 1.806030415924501684, 1e-12, 'eraRx', '31')
    vvd(r[2][1], 3.085711545336372503, 1e-12, 'eraRx', '32')
    vvd(r[2][2], 3.687721683977873065, 1e-12, 'eraRx', '33')
  })

  it('ry', () => {
    const r = ry(0.3456789, R)
    vvd(r[0][0], 0.8651847818978159930, 1e-12, 'eraRy', '11')
    vvd(r[0][1], 1.467194920539316554, 1e-12, 'eraRy', '12')
    vvd(r[0][2], 0.1875137911274457342, 1e-12, 'eraRy', '13')
    vvd(r[1][0], 3, 1e-12, 'eraRy', '21')
    vvd(r[1][1], 2, 1e-12, 'eraRy', '22')
    vvd(r[1][2], 3, 1e-12, 'eraRy', '23')
    vvd(r[2][0], 3.500207892850427330, 1e-12, 'eraRy', '31')
    vvd(r[2][1], 4.779889022262298150, 1e-12, 'eraRy', '32')
    vvd(r[2][2], 5.381899160903798712, 1e-12, 'eraRy', '33')
  })

  it('rz', () => {
    const r = rz(0.3456789, R)
    vvd(r[0][0], 2.898197754208926769, 1e-12, 'eraRz', '11')
    vvd(r[0][1], 3.500207892850427330, 1e-12, 'eraRz', '12')
    vvd(r[0][2], 2.898197754208926769, 1e-12, 'eraRz', '13')
    vvd(r[1][0], 2.144865911309686813, 1e-12, 'eraRz', '21')
    vvd(r[1][1], 0.865184781897815993, 1e-12, 'eraRz', '22')
    vvd(r[1][2], 2.144865911309686813, 1e-12, 'eraRz', '23')
    vvd(r[2][0], 3.0, 1e-12, 'eraRz', '31')
    vvd(r[2][1], 4.0, 1e-12, 'eraRz', '32')
    vvd(r[2][2], 5.0, 1e-12, 'eraRz', '33')
  })

  it('rxp', () => {
    const rp = rxp(R, [0.2, 1.5, 0.1])
    vvd(rp[0], 5.1, 1e-12, 'eraRxp', '1')
    vvd(rp[1], 3.9, 1e-12, 'eraRxp', '2')
    vvd(rp[2], 7.1, 1e-12, 'eraRxp', '3')
  })

  it('trxp', () => {
    const trp = trxp(R, [0.2, 1.5, 0.1])
    vvd(trp[0], 5.2, 1e-12, 'eraTrxp', '1')
    vvd(trp[1], 4.0, 1e-12, 'eraTrxp', '2')
    vvd(trp[2], 5.4, 1e-12, 'eraTrxp', '3')
  })

  it('rxr', () => {
    const b: Mat3 = [
      [1.0, 2.0, 2.0],
      [4.0, 1.0, 1.0],
      [3.0, 0.0, 1.0],
    ]
    const atb = rxr(R, b)
    vvd(atb[0][0], 20.0, 1e-12, 'eraRxr', '11')
    vvd(atb[0][1], 7.0, 1e-12, 'eraRxr', '12')
    vvd(atb[0][2], 9.0, 1e-12, 'eraRxr', '13')
    vvd(atb[1][0], 20.0, 1e-12, 'eraRxr', '21')
    vvd(atb[1][1], 8.0, 1e-12, 'eraRxr', '22')
    vvd(atb[1][2], 11.0, 1e-12, 'eraRxr', '23')
    vvd(atb[2][0], 34.0, 1e-12, 'eraRxr', '31')
    vvd(atb[2][1], 10.0, 1e-12, 'eraRxr', '32')
    vvd(atb[2][2], 15.0, 1e-12, 'eraRxr', '33')
  })

  it('rotations leave their argument as it was', () => {
    const r: Mat3 = [
      [2.0, 3.0, 2.0],
      [3.0, 2.0, 3.0],
      [3.0, 4.0, 5.0],
    ]
    rx(0.3456789, r)
    ry(0.3456789, r)
    rz(0.3456789, r)
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) vvd(r[i]![j]!, R[i]![j]!, 0.0, 'rx/ry/rz', `r${i}${j}`)
    }
  })
})
