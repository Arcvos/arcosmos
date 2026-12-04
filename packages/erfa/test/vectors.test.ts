// ERFA's own tests (t_erfa_c.c, ERFA 2.0.1) for angles, spherical coordinates, vectors and
// pv-vectors.
import { describe, it } from 'vitest'
import {
  anp,
  anpm,
  c2s,
  cp,
  cpv,
  cr,
  ir,
  pap,
  pas,
  pdp,
  pm,
  pmp,
  pn,
  ppp,
  ppsp,
  pv2s,
  pvdpv,
  pvm,
  pvmpv,
  pvppv,
  pvu,
  pvxpv,
  pxp,
  rx,
  rxp,
  rxr,
  ry,
  rz,
  s2c,
  s2pv,
  s2xpv,
  sepp,
  seps,
  sxp,
  sxpv,
  tr,
  trxp,
  zp,
  zpv,
  zr,
  type Mat3,
  type PV,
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

  it('s2pv', () => {
    const pv = s2pv(-3.21, 0.123, 0.456, -7.8e-6, 9.01e-6, -1.23e-5)
    vvd(pv[0][0], -0.4514964673880165228, 1e-12, 'eraS2pv', 'x')
    vvd(pv[0][1], 0.0309339427734258688, 1e-12, 'eraS2pv', 'y')
    vvd(pv[0][2], 0.0559466810510877933, 1e-12, 'eraS2pv', 'z')
    vvd(pv[1][0], 0.1292270850663260170e-4, 1e-16, 'eraS2pv', 'vx')
    vvd(pv[1][1], 0.2652814182060691422e-5, 1e-16, 'eraS2pv', 'vy')
    vvd(pv[1][2], 0.2568431853930292259e-5, 1e-16, 'eraS2pv', 'vz')
  })

  it('pv2s', () => {
    const [theta, phi, r, td, pd, rd] = pv2s([
      [-0.4514964673880165, 0.03093394277342585, 0.05594668105108779],
      [1.29227085066326e-5, 2.652814182060692e-6, 2.568431853930293e-6],
    ])
    vvd(theta, 3.073185307179586515, 1e-12, 'eraPv2s', 'theta')
    vvd(phi, 0.1229999999999999992, 1e-12, 'eraPv2s', 'phi')
    vvd(r, 0.4559999999999999757, 1e-12, 'eraPv2s', 'r')
    vvd(td, -0.7800000000000000364e-5, 1e-16, 'eraPv2s', 'td')
    vvd(pd, 0.9010000000000001639e-5, 1e-16, 'eraPv2s', 'pd')
    vvd(rd, -0.1229999999999999832e-4, 1e-16, 'eraPv2s', 'rd')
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

  it('ppsp', () => {
    const apsb = ppsp([2.0, 2.0, 3.0], 5.0, [1.0, 3.0, 4.0])
    vvd(apsb[0], 7.0, 1e-12, 'eraPpsp', '0')
    vvd(apsb[1], 17.0, 1e-12, 'eraPpsp', '1')
    vvd(apsb[2], 23.0, 1e-12, 'eraPpsp', '2')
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

describe('pv-vectors', () => {
  /** The pv-vectors of ERFA's pvdpv and pvxpv tests. */
  const A: PV = [
    [2.0, 2.0, 3.0],
    [6.0, 0.0, 4.0],
  ]
  const B: PV = [
    [1.0, 3.0, 4.0],
    [0.0, 2.0, 8.0],
  ]

  /** And of its pvmpv and pvppv tests. */
  const C: PV = [
    [2.0, 2.0, 3.0],
    [5.0, 6.0, 3.0],
  ]
  const D: PV = [
    [1.0, 3.0, 4.0],
    [3.0, 2.0, 1.0],
  ]

  it('zpv', () => {
    // ERFA's test zeroes a pv-vector; zpv takes no argument.
    const pv = zpv()
    vvd(pv[0][0], 0.0, 0.0, 'eraZpv', 'p1')
    vvd(pv[0][1], 0.0, 0.0, 'eraZpv', 'p2')
    vvd(pv[0][2], 0.0, 0.0, 'eraZpv', 'p3')
    vvd(pv[1][0], 0.0, 0.0, 'eraZpv', 'v1')
    vvd(pv[1][1], 0.0, 0.0, 'eraZpv', 'v2')
    vvd(pv[1][2], 0.0, 0.0, 'eraZpv', 'v3')
  })

  it('cpv', () => {
    const c = cpv([
      [0.3, 1.2, -2.5],
      [-0.5, 3.1, 0.9],
    ])
    vvd(c[0][0], 0.3, 0.0, 'eraCpv', 'p1')
    vvd(c[0][1], 1.2, 0.0, 'eraCpv', 'p2')
    vvd(c[0][2], -2.5, 0.0, 'eraCpv', 'p3')
    vvd(c[1][0], -0.5, 0.0, 'eraCpv', 'v1')
    vvd(c[1][1], 3.1, 0.0, 'eraCpv', 'v2')
    vvd(c[1][2], 0.9, 0.0, 'eraCpv', 'v3')
  })

  it('pvu', () => {
    const upv = pvu(2920.0, [
      [126668.5912743160734, 2136.792716839935565, -245251.2339876830229],
      [-0.4051854035740713039e-2, -0.6253919754866175788e-2, 0.1189353719774107615e-1],
    ])
    vvd(upv[0][0], 126656.7598605317105, 1e-6, 'eraPvu', 'p1')
    vvd(upv[0][1], 2118.531271155726332, 1e-8, 'eraPvu', 'p2')
    vvd(upv[0][2], -245216.5048590656190, 1e-6, 'eraPvu', 'p3')
    vvd(upv[1][0], -0.4051854035740713039e-2, 1e-12, 'eraPvu', 'v1')
    vvd(upv[1][1], -0.6253919754866175788e-2, 1e-12, 'eraPvu', 'v2')
    vvd(upv[1][2], 0.1189353719774107615e-1, 1e-12, 'eraPvu', 'v3')
  })

  it('s2xpv', () => {
    const spv = s2xpv(2.0, 3.0, [
      [0.3, 1.2, -2.5],
      [0.5, 2.3, -0.4],
    ])
    vvd(spv[0][0], 0.6, 1e-12, 'eraS2xpv', 'p1')
    vvd(spv[0][1], 2.4, 1e-12, 'eraS2xpv', 'p2')
    vvd(spv[0][2], -5.0, 1e-12, 'eraS2xpv', 'p3')
    vvd(spv[1][0], 1.5, 1e-12, 'eraS2xpv', 'v1')
    vvd(spv[1][1], 6.9, 1e-12, 'eraS2xpv', 'v2')
    vvd(spv[1][2], -1.2, 1e-12, 'eraS2xpv', 'v3')
  })

  it('sxpv', () => {
    const spv = sxpv(2.0, [
      [0.3, 1.2, -2.5],
      [0.5, 3.2, -0.7],
    ])
    vvd(spv[0][0], 0.6, 0.0, 'eraSxpv', 'p1')
    vvd(spv[0][1], 2.4, 0.0, 'eraSxpv', 'p2')
    vvd(spv[0][2], -5.0, 0.0, 'eraSxpv', 'p3')
    vvd(spv[1][0], 1.0, 0.0, 'eraSxpv', 'v1')
    vvd(spv[1][1], 6.4, 0.0, 'eraSxpv', 'v2')
    vvd(spv[1][2], -1.4, 0.0, 'eraSxpv', 'v3')
  })

  it('pvm', () => {
    const [r, s] = pvm([
      [0.3, 1.2, -2.5],
      [0.45, -0.25, 1.1],
    ])
    vvd(r, 2.789265136196270604, 1e-12, 'eraPvm', 'r')
    vvd(s, 1.214495780149111922, 1e-12, 'eraPvm', 's')
  })

  it('pvdpv', () => {
    const adb = pvdpv(A, B)
    vvd(adb[0], 20.0, 1e-12, 'eraPvdpv', '1')
    vvd(adb[1], 50.0, 1e-12, 'eraPvdpv', '2')
  })

  it('pvmpv', () => {
    const amb = pvmpv(C, D)
    vvd(amb[0][0], 1.0, 1e-12, 'eraPvmpv', '11')
    vvd(amb[0][1], -1.0, 1e-12, 'eraPvmpv', '21')
    vvd(amb[0][2], -1.0, 1e-12, 'eraPvmpv', '31')
    vvd(amb[1][0], 2.0, 1e-12, 'eraPvmpv', '12')
    vvd(amb[1][1], 4.0, 1e-12, 'eraPvmpv', '22')
    vvd(amb[1][2], 2.0, 1e-12, 'eraPvmpv', '32')
  })

  it('pvppv', () => {
    const apb = pvppv(C, D)
    vvd(apb[0][0], 3.0, 1e-12, 'eraPvppv', 'p1')
    vvd(apb[0][1], 5.0, 1e-12, 'eraPvppv', 'p2')
    vvd(apb[0][2], 7.0, 1e-12, 'eraPvppv', 'p3')
    vvd(apb[1][0], 8.0, 1e-12, 'eraPvppv', 'v1')
    vvd(apb[1][1], 8.0, 1e-12, 'eraPvppv', 'v2')
    vvd(apb[1][2], 4.0, 1e-12, 'eraPvppv', 'v3')
  })

  it('pvxpv', () => {
    const axb = pvxpv(A, B)
    vvd(axb[0][0], -1.0, 1e-12, 'eraPvxpv', 'p1')
    vvd(axb[0][1], -5.0, 1e-12, 'eraPvxpv', 'p2')
    vvd(axb[0][2], 4.0, 1e-12, 'eraPvxpv', 'p3')
    vvd(axb[1][0], -2.0, 1e-12, 'eraPvxpv', 'v1')
    vvd(axb[1][1], -36.0, 1e-12, 'eraPvxpv', 'v2')
    vvd(axb[1][2], 22.0, 1e-12, 'eraPvxpv', 'v3')
  })

  it('pv2s of a null position extrapolates along the velocity, and of nothing gives zeroes', () => {
    const [theta, phi, r, td, pd, rd] = pv2s([
      [0.0, 0.0, 0.0],
      [0.0, 1.0, 1.0],
    ])
    vvd(theta, Math.PI / 2, 1e-15, 'pv2s', 'theta')
    vvd(phi, Math.PI / 4, 1e-15, 'pv2s', 'phi')
    vvd(r, 0.0, 0.0, 'pv2s', 'r')
    vvd(td, 0.0, 0.0, 'pv2s', 'td')
    vvd(pd, 0.0, 0.0, 'pv2s', 'pd')
    vvd(rd, Math.SQRT2, 1e-15, 'pv2s', 'rd')
    for (const x of pv2s(zpv())) vvd(x, 0.0, 0.0, 'pv2s', 'null')
  })
})
