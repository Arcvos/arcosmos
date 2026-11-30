// Gaia G and BP - RP estimated from Hipparcos photometry (hipparcos-photometry.ts).
import { describe, expect, it } from 'vitest'
import { gaiaEstimate } from '../../src/v1/hipparcos-photometry.ts'

// Betelgeuse (HIP 27989) and Sirius (HIP 32349), as the new reduction publishes them.
const BETELGEUSE = { hp: 0.4997, hpError: 0.0234, bV: 1.5, bVError: 0.51, vI: 2.32, parallax: 6.55, parallaxError: 0.83 }
const SIRIUS = { hp: -1.0876, hpError: 0.0024, bV: 0.009, bVError: 0.007, vI: -0.02, parallax: 379.21, parallaxError: 1.58 }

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

  it('takes G from V-I when the error of B-V would make it worse', () => {
    const e = gaiaEstimate(BETELGEUSE)!
    expect(e.g.from).toBe('v_i')
    expect(e.g.value).toBeCloseTo(0.4997 + 0.01546 - 0.4308 * 2.32 - 0.01872 * 2.32 ** 2, 12)
    expect(e.g.sigma).toBeCloseTo(Math.hypot(0.08191, 0.0234), 12)
    // A red supergiant: very luminous, very red.
    expect(e.absoluteG!.value).toBeCloseTo(e.g.value + 5 * Math.log10(6.55) - 10, 12)
    expect(e.absoluteG!.value).toBeLessThan(-6)
    expect(e.bpRp!.value).toBeGreaterThan(2.3)
    expect(e.absoluteG!.parallaxSigma).toBeCloseTo(5 / Math.LN10 * 0.83 / 6.55, 12)
    expect(e.absoluteG!.sigma).toBeCloseTo(Math.hypot(e.g.sigma, e.absoluteG!.parallaxSigma!), 12)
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

  it('gives no absolute magnitude without a positive parallax', () => {
    expect(gaiaEstimate({ ...SIRIUS, parallax: -0.4 })!.absoluteG).toBeNull()
    expect(gaiaEstimate({ ...SIRIUS, parallax: 0 })!.absoluteG).toBeNull()
  })
})
