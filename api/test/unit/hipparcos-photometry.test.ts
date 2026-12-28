// Gaia G and BP - RP estimated from Hipparcos photometry (hipparcos-photometry.ts).
import { describe, expect, it } from 'vitest'
import { HP_SATURATED_BELOW, gaiaEstimate } from '../../src/v1/hipparcos-photometry.ts'

// Betelgeuse (HIP 27989) and Sirius (HIP 32349), as the new reduction publishes them, at
// distances from their parallaxes: Betelgeuse's MacLeod et al. 2025 5.8 ± 0.4 mas, the one its
// radius is computed at, and Sirius's Hipparcos 379.21 ± 1.58 mas.
const BETELGEUSE = {
  hp: 0.4997, hpError: 0.0234, bV: 1.5, bVError: 0.51, vI: 2.32, distance: 1000 / 5.8, distanceError: 1000 / 5.8 * 0.4 / 5.8,
}
const SIRIUS = {
  hp: -1.0876, hpError: 0.0024, bV: 0.009, bVError: 0.007, vI: -0.02,
  distance: 1000 / 379.21, distanceError: 1000 / 379.21 * 1.58 / 379.21,
}
/** Sirius's V in SIMBAD (Ducati 2002), which gives no error. */
const SIRIUS_V = { value: -1.46, error: null }

describe('gaiaEstimate', () => {
  it('takes G from B-V when its error is small, by the published polynomial', () => {
    const e = gaiaEstimate(SIRIUS)!
    expect(e.g.from).toBe('b_v')
    const gHp = -0.02392 - 0.4069 * 0.009 + 0.04569 * 0.009 ** 2 - 0.0452 * 0.009 ** 3
    expect(e.g.value).toBeCloseTo(-1.0876 + gHp, 12)
    // The fit's scatter, the color's error through the slope, and Hp's error.
    const slope = -0.4069 + 2 * 0.04569 * 0.009 - 3 * 0.0452 * 0.009 ** 2
    expect(e.g.sigma).toBeCloseTo(Math.hypot(0.02417, slope * 0.007, 0.0024), 12)
    expect(e.bpRp!.value).toBeCloseTo(-0.01612 + 1.274 * -0.02 - 0.08143 * 0.0004, 12)
    expect(e.bpRp!.sigma).toBe(0.082)
  })

  it('takes G from V where Hp is saturated, by the published polynomial', () => {
    const e = gaiaEstimate({ ...SIRIUS, v: SIRIUS_V })!
    expect(e.g.from).toBe('v')
    const gV = -0.04749 - 0.0124 * 0.009 - 0.2901 * 0.009 ** 2 + 0.02008 * 0.009 ** 3
    expect(e.g.value).toBeCloseTo(-1.46 + gV, 12)
    // The fit's scatter and the color's error through the slope; Hp's error has no part.
    const slope = -0.0124 - 2 * 0.2901 * 0.009 + 3 * 0.02008 * 0.009 ** 2
    expect(e.g.sigma).toBeCloseTo(Math.hypot(0.04772, slope * 0.007), 12)
    // About 0.39 mag brighter than Hp gives: Hipparcos counted too few of Sirius's photons.
    expect(gaiaEstimate(SIRIUS)!.g.value - e.g.value).toBeCloseTo(0.39, 2)
    // V's own error is added where there is one, and BP - RP and the distance are unchanged.
    const withError = gaiaEstimate({ ...SIRIUS, v: { value: -1.46, error: 0.01 } })!
    expect(withError.g.sigma).toBeCloseTo(Math.hypot(0.04772, slope * 0.007, 0.01), 12)
    expect(e.bpRp).toEqual(gaiaEstimate(SIRIUS)!.bpRp)
    expect(e.absoluteG!.value).toBeCloseTo(e.g.value - 5 * Math.log10(1000 / 379.21 / 10), 12)
  })

  it('takes G from V only where Hp is saturated, and only with a usable B-V', () => {
    // A star at or fainter than the threshold keeps its Hp, given a V or not.
    expect(gaiaEstimate({ ...SIRIUS, hp: HP_SATURATED_BELOW, v: SIRIUS_V })!.g.from).toBe('b_v')
    // Without a V, or a B-V with an error, a saturated star keeps the estimate from its Hp.
    expect(gaiaEstimate({ ...SIRIUS, v: null })!.g.from).toBe('b_v')
    expect(gaiaEstimate({ ...SIRIUS, bVError: null, v: SIRIUS_V })!.g.from).toBe('v_i')
    expect(gaiaEstimate({ ...SIRIUS, bV: 3.5, v: SIRIUS_V })!.g.from).toBe('v_i')
  })

  it('takes G from V-I when the error of B-V would make it worse', () => {
    const e = gaiaEstimate(BETELGEUSE)!
    expect(e.g.from).toBe('v_i')
    expect(e.g.value).toBeCloseTo(0.4997 + 0.01546 - 0.4308 * 2.32 - 0.01872 * 2.32 ** 2, 12)
    expect(e.g.sigma).toBeCloseTo(Math.hypot(0.08191, 0.0234), 12)
    // A red supergiant: very luminous, very red.
    expect(e.absoluteG!.value).toBeCloseTo(e.g.value + 5 * Math.log10(5.8) - 10, 12)
    expect(e.absoluteG!.value).toBeLessThan(-6)
    expect(e.bpRp!.value).toBeGreaterThan(2.3)
    // At a distance from a parallax, the distance's share of the error is the parallax's.
    expect(e.absoluteG!.distanceSigma).toBeCloseTo(5 / Math.LN10 * 0.4 / 5.8, 12)
    expect(e.absoluteG!.sigma).toBeCloseTo(Math.hypot(e.g.sigma, e.absoluteG!.distanceSigma!), 12)
  })

  it('uses each relation only inside the color range it was fitted in', () => {
    // B-V past 1.9 and no V-I: nothing to estimate from.
    expect(gaiaEstimate({ ...SIRIUS, bV: 2.1, vI: null })).toBeNull()
    // V-I past 3.5 still gives G (to 5.0), but no BP - RP.
    const red = gaiaEstimate({ ...BETELGEUSE, bV: null, bVError: null, vI: 4 })!
    expect(red.g.from).toBe('v_i')
    expect(red.bpRp).toBeNull()
    expect(gaiaEstimate({ ...BETELGEUSE, bV: null, bVError: null, vI: 5 })).toBeNull()
  })

  it('needs an error on B-V to use it, and a color at all', () => {
    expect(gaiaEstimate({ ...SIRIUS, bVError: null })!.g.from).toBe('v_i')
    expect(gaiaEstimate({ ...SIRIUS, bV: null, bVError: null, vI: null })).toBeNull()
  })

  it('gives no absolute magnitude without a distance', () => {
    expect(gaiaEstimate({ ...SIRIUS, distance: null, distanceError: null })!.absoluteG).toBeNull()
    expect(gaiaEstimate({ ...SIRIUS, distance: 0 })!.absoluteG).toBeNull()
  })

  it('gives an absolute magnitude without an error at a distance without one', () => {
    const e = gaiaEstimate({ ...SIRIUS, distanceError: null })!
    expect(e.absoluteG!.value).toBeCloseTo(e.g.value - 5 * Math.log10(1000 / 379.21 / 10), 12)
    expect(e.absoluteG!.distanceSigma).toBeNull()
    expect(e.absoluteG!.sigma).toBeNull()
  })
})
