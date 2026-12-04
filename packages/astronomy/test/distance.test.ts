// Distances from parallaxes and distance moduli against Astropy's Distance, errors against the
// uncertainties package (fixtures/astropy.json, written by oracle/generate.py).
import { describe, expect, it } from 'vitest'
import {
  UncertaintyError, distanceFromParallax, distanceModulus, distanceModulusPc, parallaxDistancePc, q,
} from '../src/index.ts'
import fixture from './fixtures/astropy.json' with { type: 'json' }
import { expectClose } from './helpers.ts'

describe('distance from a parallax', () => {
  it(`gives Astropy's distance, its error to first order (${fixture.distances.parallaxes.length} parallaxes)`, () => {
    for (const c of fixture.distances.parallaxes) {
      const label = `${c.value} ± ${c.sigma} ${c.unit}`
      const d = distanceFromParallax(q(c.value, c.unit as 'mas', { sigma: c.sigma }))
      expect(d.unit.toString(), label).toBe('pc')
      expectClose(d.value, c.distance_pc, label)
      expectClose(d.sigma ?? NaN, c.distance_sigma_pc, `${label}, sigma`, { relative: 1e-14 })
      if (c.unit === 'mas') expectClose(parallaxDistancePc(c.value), c.distance_pc, `${label}, plain`)
    }
  })

  it('gives none for a parallax of zero or less', () => {
    expect(() => distanceFromParallax(q(0, 'mas'))).toThrow(RangeError)
    expect(() => distanceFromParallax(q(-0.3, 'mas', { sigma: 0.2 }))).toThrow(/no distance/)
    expect(parallaxDistancePc(0)).toBeNaN()
    expect(parallaxDistancePc(-0.3)).toBeNaN()
  })

  it('refuses what first-order propagation doesn\'t define', () => {
    expect(() => distanceFromParallax(q(2, 'mas', { limit: 'lower' }))).toThrow(UncertaintyError)
    expect(() => distanceFromParallax(q(2, 'mas', { uncertainty: { kind: 'asymmetric', plus: 0.1, minus: -0.2 } })))
      .toThrow(UncertaintyError)
  })

  it('keeps an unknown error unknown', () => {
    expect(distanceFromParallax(q(2, 'mas')).uncertainty).toBeNull()
  })
})

describe('distance modulus', () => {
  it(`gives Astropy's distmod, its error to first order (${fixture.distances.moduli.length} distances)`, () => {
    for (const c of fixture.distances.moduli) {
      const label = `${c.value} ± ${c.sigma} ${c.unit}`
      const mu = distanceModulus(q(c.value, c.unit as 'pc', { sigma: c.sigma }))
      expect(mu.unit.toString(), label).toBe('mag')
      expectClose(mu.value, c.distmod_mag, label, { absolute: 1e-14 })
      expectClose(mu.sigma ?? NaN, c.distmod_sigma_mag, `${label}, sigma`, { relative: 1e-14 })
      if (c.unit === 'pc') expectClose(distanceModulusPc(c.value), c.distmod_mag, `${label}, plain`, { absolute: 1e-14 })
    }
  })

  it('turns an apparent magnitude and a parallax into an absolute magnitude', () => {
    // Proxima Centauri: G 8.984749, parallax 768.0665 ± 0.0499 mas (Gaia DR3).
    const mu = distanceModulus(distanceFromParallax(q(768.0665, 'mas', { sigma: 0.0499 })))
    const absolute = q(8.984749, 'mag', { sigma: 0.0028 }).minus(mu)
    expectClose(absolute.value, 8.984749 + 5 * Math.log10(768.0665) - 10, 'M_G', { absolute: 1e-14 })
    expectClose(mu.sigma ?? NaN, (5 / Math.LN10) * 0.0499 / 768.0665, 'the parallax\'s share', { relative: 1e-14 })
    expectClose(absolute.sigma ?? NaN, Math.hypot(0.0028, mu.sigma ?? NaN), 'sigma')
  })

  it('gives none for a distance of zero or less', () => {
    expect(() => distanceModulus(q(0, 'pc'))).toThrow(RangeError)
    expect(distanceModulusPc(0)).toBeNaN()
    expect(distanceModulusPc(-1)).toBeNaN()
  })
})
