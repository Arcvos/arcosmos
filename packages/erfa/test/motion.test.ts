// ERFA's own tests (t_erfa_c.c, ERFA 2.0.1) for star motion: catalog data to and from
// pv-vectors, space motion between epochs, and proper motion and parallax. Then each status
// these functions return, and what they leave unset.
import { describe, expect, it } from 'vitest'
import {
  DAS2R,
  DC,
  DD2R,
  DJY,
  DR2AS,
  pmpx,
  pmsafe,
  pvstar,
  seps,
  starpm,
  starpv,
  type PV,
} from '../src/index.ts'
import { viv, vvd } from './helpers.ts'

describe("ERFA's tests", () => {
  it('starpv', () => {
    const [pv, j] = starpv(0.01686756, -1.093989828, -1.78323516e-5, 2.336024047e-6, 0.74723, -21.6)
    vvd(pv[0][0], 126668.5912743160601, 1e-10, 'eraStarpv', '11')
    vvd(pv[0][1], 2136.792716839935195, 1e-12, 'eraStarpv', '12')
    vvd(pv[0][2], -245251.2339876830091, 1e-10, 'eraStarpv', '13')
    vvd(pv[1][0], -0.4051854008955659551e-2, 1e-13, 'eraStarpv', '21')
    vvd(pv[1][1], -0.6253919754414777970e-2, 1e-15, 'eraStarpv', '22')
    vvd(pv[1][2], 0.1189353714588109341e-1, 1e-13, 'eraStarpv', '23')
    viv(j, 0, 'eraStarpv', 'j')
  })

  it('pvstar', () => {
    const pv: PV = [
      [126668.5912743160601, 2136.792716839935195, -245251.2339876830091],
      [-0.4051854035740712739e-2, -0.6253919754866173866e-2, 0.1189353719774107189e-1],
    ]
    const [ra, dec, pmr, pmd, px, rv, j] = pvstar(pv)
    vvd(ra, 0.1686756e-1, 1e-12, 'eraPvstar', 'ra')
    vvd(dec, -1.093989828, 1e-12, 'eraPvstar', 'dec')
    vvd(pmr, -0.1783235160000472788e-4, 1e-16, 'eraPvstar', 'pmr')
    vvd(pmd, 0.2336024047000619347e-5, 1e-16, 'eraPvstar', 'pmd')
    vvd(px, 0.74723, 1e-12, 'eraPvstar', 'px')
    vvd(rv, -21.60000010107306010, 1e-11, 'eraPvstar', 'rv')
    viv(j, 0, 'eraPvstar', 'j')
  })

  it('starpm', () => {
    const [ra2, dec2, pmr2, pmd2, px2, rv2, j] = starpm(
      0.01686756, -1.093989828, -1.78323516e-5, 2.336024047e-6, 0.74723, -21.6,
      2400000.5, 50083.0, 2400000.5, 53736.0,
    )
    vvd(ra2, 0.01668919069414256149, 1e-13, 'eraStarpm', 'ra')
    vvd(dec2, -1.093966454217127897, 1e-13, 'eraStarpm', 'dec')
    vvd(pmr2, -0.1783662682153176524e-4, 1e-17, 'eraStarpm', 'pmr')
    vvd(pmd2, 0.2338092915983989595e-5, 1e-17, 'eraStarpm', 'pmd')
    vvd(px2, 0.7473533835317719243, 1e-13, 'eraStarpm', 'px')
    vvd(rv2, -21.59905170476417175, 1e-11, 'eraStarpm', 'rv')
    viv(j, 0, 'eraStarpm', 'j')
  })

  it('pmsafe', () => {
    const [ra2, dec2, pmr2, pmd2, px2, rv2, j] = pmsafe(
      1.234, 0.789, 1e-5, -2e-5, 1e-2, 10.0,
      2400000.5, 48348.5625, 2400000.5, 51544.5,
    )
    vvd(ra2, 1.234087484501017061, 1e-12, 'eraPmsafe', 'ra2')
    vvd(dec2, 0.7888249982450468567, 1e-12, 'eraPmsafe', 'dec2')
    vvd(pmr2, 0.9996457663586073988e-5, 1e-12, 'eraPmsafe', 'pmr2')
    vvd(pmd2, -0.2000040085106754565e-4, 1e-16, 'eraPmsafe', 'pmd2')
    vvd(px2, 0.9999997295356830666e-2, 1e-12, 'eraPmsafe', 'px2')
    vvd(rv2, 10.38468380293920069, 1e-10, 'eraPmsafe', 'rv2')
    viv(j, 0, 'eraPmsafe', 'j')
  })

  it('pmpx', () => {
    const pco = pmpx(1.234, 0.789, 1e-5, -2e-5, 1e-2, 10.0, 8.75, [0.9, 0.4, 0.1])
    vvd(pco[0], 0.2328137623960308438, 1e-12, 'eraPmpx', '1')
    vvd(pco[1], 0.6651097085397855328, 1e-12, 'eraPmpx', '2')
    vvd(pco[2], 0.7095257765896359837, 1e-12, 'eraPmpx', '3')
  })
})

/** RA, Dec, proper motions, parallax and radial velocity, as starpv takes them. */
type Star = [ra: number, dec: number, pmr: number, pmd: number, px: number, rv: number]

/** Barnard's star, about as Gaia DR3 gives it (J2016.0). */
const BARNARD_DEC = 4.73942 * DD2R
const BARNARD: Star = [
  269.4485 * DD2R, BARNARD_DEC,
  (-0.801551 * DAS2R) / Math.cos(BARNARD_DEC), 10.362394 * DAS2R,
  0.5469759, -110.47,
]

/** A transverse speed, as a fraction of c, as the Dec proper motion of a star at 1 pc. */
const atOnePc = (fraction: number): number => (fraction * DC * DJY) / DR2AS

describe('starpv statuses', () => {
  it('a zero or negative parallax puts the star on the celestial sphere: 1', () => {
    for (const px of [0.0, -0.01, 9.9e-8]) {
      const [pv, j] = starpv(1.0, 0.5, 0.0, 0.0, px, 10.0)
      viv(j, 1, 'starpv', `px ${px}`)
      vvd(Math.hypot(...pv[0]), DR2AS / 1e-7, 1e-12 * (DR2AS / 1e-7), 'starpv', 'r')
    }
    // Exactly PXMIN isn't overridden.
    viv(starpv(1.0, 0.5, 0.0, 0.0, 1e-7, 10.0)[1], 0, 'starpv', 'px PXMIN')
  })

  it('a speed over half that of light is set to zero: 2', () => {
    const [pv, j] = starpv(1.0, 0.5, 0.0, atOnePc(0.51), 1.0, 0.0)
    viv(j, 2, 'starpv', 'j')
    for (const v of pv[1]) vvd(v, 0.0, 0.0, 'starpv', 'v')
  })

  it('both: 3, as for any real proper motion at zero parallax', () => {
    viv(starpv(1.0, 0.5, 0.0, 1e-6, 0.0, 10.0)[1], 3, 'starpv', 'j')
  })

  it("the relativistic iteration that doesn't settle within 100 rounds: 4", () => {
    // ERFA stops once neither correction term changes by less than before. Near 0.4 c the
    // terms keep alternating in their last bits, so it never does. At RA and Dec zero every
    // step is exact arithmetic, and pyerfa gives 4 too.
    viv(starpv(0.0, 0.0, 0.0, 0.12, 1.0, 0.0)[1], 4, 'starpv', 'j')
    viv(starpv(0.0, 0.0, 0.0, 1e-8, 0.0, 15000.0)[1], 5, 'starpv', 'j')
  })

  it('a real star converges: 0', () => {
    viv(starpv(...BARNARD)[1], 0, 'starpv', 'j')
  })
})

describe('pvstar', () => {
  it('leaves its argument as it was (ERFA overwrites its velocity)', () => {
    const pv: PV = [
      [126668.5912743160601, 2136.792716839935195, -245251.2339876830091],
      [-0.4051854035740712739e-2, -0.6253919754866173866e-2, 0.1189353719774107189e-1],
    ]
    const copy = JSON.stringify(pv)
    pvstar(pv)
    expect(JSON.stringify(pv)).toBe(copy)
  })

  it('inverts starpv', () => {
    const [pv] = starpv(...BARNARD)
    const [ra, dec, pmr, pmd, px, rv, j] = pvstar(pv)
    viv(j, 0, 'pvstar', 'j')
    vvd(ra, BARNARD[0], 1e-14, 'pvstar', 'ra')
    vvd(dec, BARNARD[1], 1e-14, 'pvstar', 'dec')
    vvd(pmr, BARNARD[2], 1e-18, 'pvstar', 'pmr')
    vvd(pmd, BARNARD[3], 1e-18, 'pvstar', 'pmd')
    vvd(px, BARNARD[4], 1e-14, 'pvstar', 'px')
    vvd(rv, BARNARD[5], 1e-9, 'pvstar', 'rv')
  })

  it('a superluminal speed: -1, every output unset', () => {
    const result = pvstar([
      [1e5, 0.0, 0.0],
      [0.0, 1.01 * DC, 0.0],
    ])
    expect(result).toEqual([NaN, NaN, NaN, NaN, NaN, NaN, -1])
  })

  it('a null position: -2, every output unset but dec, which pv2s has set', () => {
    const [ra, dec, pmr, pmd, px, rv, j] = pvstar([
      [0.0, 0.0, 0.0],
      [0.01, 0.0, 0.01],
    ])
    viv(j, -2, 'pvstar', 'j')
    vvd(dec, Math.PI / 4, 1e-15, 'pvstar', 'dec')
    for (const x of [ra, pmr, pmd, px, rv]) expect(x).toBeNaN()
  })
})

describe('starpm and pmsafe statuses', () => {
  // J2000 to 40 Julian years later.
  const EPOCHS: [number, number, number, number] = [2451545.0, 0.0, 2400000.5, 66154.5]

  it('a real star moves without warnings: 0', () => {
    viv(starpm(...BARNARD, ...EPOCHS)[6], 0, 'starpm', 'j')
    viv(pmsafe(...BARNARD, ...EPOCHS)[6], 0, 'pmsafe', 'j')
  })

  it('at zero parallax, starpm zeroes the space motion (3), and pmsafe raises the parallax (1)', () => {
    const star: Star = [1.0, 0.5, 1e-7, -2e-7, 0.0, 30.0]
    const [ra2, dec2, pmr2, pmd2, px2, rv2, j] = starpm(...star, ...EPOCHS)
    viv(j, 3, 'starpm', 'j')
    vvd(ra2, star[0], 1e-15, 'starpm', 'ra, not moved')
    vvd(dec2, star[1], 1e-15, 'starpm', 'dec, not moved')
    for (const x of [pmr2, pmd2, rv2]) vvd(x, 0.0, 1e-20, 'starpm', 'no motion')
    vvd(px2, 1e-7, 1e-20, 'starpm', 'px, PXMIN')

    const [ra3, dec3, pmr3, pmd3, px3, , k] = pmsafe(...star, ...EPOCHS)
    viv(k, 1, 'pmsafe', 'j')
    // The parallax used is 326 times the proper motion in a year, in radians.
    const pm = seps(star[0], star[1], star[0] + star[2], star[1] + star[3])
    vvd(px3, 326.0 * pm, 1e-6 * 326.0 * pm, 'pmsafe', 'px')
    vvd(ra3, star[0] + 40 * star[2], 1e-10, 'pmsafe', 'ra, moved')
    vvd(dec3, star[1] + 40 * star[3], 1e-10, 'pmsafe', 'dec, moved')
    vvd(pmr3, star[2], 1e-11, 'pmsafe', 'pmr')
    vvd(pmd3, star[3], 1e-11, 'pmsafe', 'pmd')
  })

  it('pmsafe raises a parallax too small for its proper motion, and a negative one: 1', () => {
    // Barnard's star's proper motion at 1 mas would be 49,000 km/s.
    const far: Star = [BARNARD[0], BARNARD[1], BARNARD[2], BARNARD[3], 0.001, BARNARD[5]]
    viv(pmsafe(...far, ...EPOCHS)[6], 1, 'pmsafe', 'too small')
    viv(starpm(...far, ...EPOCHS)[6], 0, 'starpm', 'too small')
    // No proper motion: the parallax is raised to PXMIN, 5e-7 arcsec.
    const [, , , , px2, , j] = pmsafe(1.0, 0.5, 0.0, 0.0, -0.002, 30.0, ...EPOCHS)
    viv(j, 1, 'pmsafe', 'negative')
    vvd(px2, 5e-7, 1e-15, 'pmsafe', 'px')
  })

  it('a radial velocity over half that of light is set to zero: 2, and 3 at zero parallax', () => {
    viv(pmsafe(1.0, 0.5, 1e-8, 1e-8, 0.1, 160000.0, ...EPOCHS)[6], 2, 'pmsafe', 'j')
    viv(pmsafe(1.0, 0.5, 1e-8, 1e-8, 0.0, 160000.0, ...EPOCHS)[6], 3, 'pmsafe', 'j')
    viv(starpm(1.0, 0.5, 0.0, 0.0, 0.1, 160000.0, ...EPOCHS)[6], 2, 'starpm', 'j')
  })

  it("starpm passes on starpv's non-convergence: 4", () => {
    viv(starpm(0.0, 0.0, 0.0, 0.12, 1.0, 0.0, ...EPOCHS)[6], 4, 'starpm', 'j')
  })
})
