// The habitable zone against Kopparapu et al. 2014 (ApJL 787, L29): its Table 1, what its
// abstract says of the mass-dependent inner edge, and the Sun's zone.
import { describe, expect, it } from 'vitest'
import {
  HABITABLE_ZONE_LIMITS, KOPPARAPU_2014, NOMINAL_SOLAR_TEMPERATURE, habitableZone, habitableZoneFlux,
  habitableZonePlace,
} from '../src/index.ts'

describe('the edges as starlight', () => {
  it("are Table 1's S_eff_sun at 5780 K, the fits' reference temperature", () => {
    expect(habitableZoneFlux(5780).flux).toEqual({
      recentVenus: 1.776, runawayGreenhouse: 1.107, maximumGreenhouse: 0.356, earlyMars: 0.32,
    })
    expect(habitableZoneFlux(5780, { planetMass: 0.1 }).flux.runawayGreenhouse).toBe(0.99)
    expect(habitableZoneFlux(5780, { planetMass: 5 }).flux.runawayGreenhouse).toBe(1.188)
  })

  it("move the inner edge as the paper's abstract says: about 10% less light for 0.1 Earth masses, 7% more for 5", () => {
    for (const t of [2600, 3500, 5780, 7200]) {
      const earth = habitableZoneFlux(t).flux.runawayGreenhouse
      const light = habitableZoneFlux(t, { planetMass: 0.1 }).flux.runawayGreenhouse / earth
      const heavy = habitableZoneFlux(t, { planetMass: 5 }).flux.runawayGreenhouse / earth
      expect(light, `${t} K`).toBeGreaterThan(0.88)
      expect(light, `${t} K`).toBeLessThan(0.91)
      expect(heavy, `${t} K`).toBeGreaterThan(1.06)
      expect(heavy, `${t} K`).toBeLessThan(1.08)
    }
  })

  it('lie inner to outer, and each takes more light around a hotter star: the band slants', () => {
    let last: Record<string, number> | null = null
    for (let t = 2600; t <= 7200; t += 100) {
      const { flux } = habitableZoneFlux(t)
      const order = HABITABLE_ZONE_LIMITS.map((limit) => flux[limit])
      expect(order, `${t} K`).toEqual([...order].sort((a, b) => b - a))
      if (last) for (const limit of HABITABLE_ZONE_LIMITS) expect(flux[limit], `${limit} at ${t} K`).toBeGreaterThan(last[limit]!)
      last = flux
    }
  })

  it("clamp a star outside the fits' 2600 to 7200 K to the nearest end, and say so", () => {
    const trappist = habitableZoneFlux(2566)
    expect(trappist).toMatchObject({ temperature: 2600, clamped: true })
    expect(trappist.flux).toEqual(habitableZoneFlux(2600).flux)
    expect(habitableZoneFlux(7500)).toMatchObject({ temperature: 7200, clamped: true })
    expect(habitableZoneFlux(2600)).toMatchObject({ temperature: 2600, clamped: false })
    expect(habitableZoneFlux(5000)).toMatchObject({ temperature: 5000, clamped: false, model: 'kopparapu_2014', planetMass: 1 })
    expect(KOPPARAPU_2014.temperatureRange).toEqual([2600, 7200])
  })
})

describe('the edges as distances', () => {
  it("put the Sun's zone at 0.75, 0.95, 1.68 and 1.77 au", () => {
    const sun = habitableZone(NOMINAL_SOLAR_TEMPERATURE, 1)
    expect(sun.distance.recentVenus).toBeCloseTo(0.751, 3)
    expect(sun.distance.runawayGreenhouse).toBeCloseTo(0.951, 3)
    expect(sun.distance.maximumGreenhouse).toBeCloseTo(1.677, 3)
    expect(sun.distance.earlyMars).toBeCloseTo(1.769, 3)
    expect(sun.luminosity).toBe(1)
  })

  it('are sqrt(L / S_eff), so a star 100 times as luminous has its zone 10 times as far', () => {
    const one = habitableZone(4500, 0.2)
    const hundred = habitableZone(4500, 20)
    for (const limit of HABITABLE_ZONE_LIMITS) {
      expect(one.distance[limit]).toBeCloseTo(Math.sqrt(0.2 / one.flux[limit]), 15)
      expect(hundred.distance[limit] / one.distance[limit]).toBeCloseTo(10, 12)
    }
  })

  it("put TRAPPIST-1's zone about 35 times closer than the Sun's", () => {
    // The NASA Exoplanet Archive's TRAPPIST-1: log L = -3.25727, 2566 K (clamped to 2600 K).
    const trappist = habitableZone(2566, 10 ** -3.25727)
    expect(trappist.distance.runawayGreenhouse).toBeCloseTo(0.0246, 4)
    expect(trappist.distance.maximumGreenhouse).toBeCloseTo(0.0498, 4)
    const sun = habitableZone(NOMINAL_SOLAR_TEMPERATURE, 1)
    const ratio = sun.distance.maximumGreenhouse / trappist.distance.maximumGreenhouse
    expect(ratio).toBeGreaterThan(30)
    expect(ratio).toBeLessThan(40)
  })
})

describe('where a planet sits', () => {
  // The Sun's planets at their semi-major axes (JPL's approximate elements), S = 1 / a^2.
  const at = (au: number) => habitableZonePlace(1 / au ** 2, NOMINAL_SOLAR_TEMPERATURE)

  it('puts Venus inside the zone, Earth and Mars in the conservative zone, and Jupiter beyond it', () => {
    expect(at(0.72333566)).toBe('interior')
    expect(at(1.00000261)).toBe('conservative')
    expect(at(1.52371034)).toBe('conservative')
    expect(at(5.202887)).toBe('exterior')
  })

  it('counts each edge as inside the zone it bounds', () => {
    const { flux } = habitableZoneFlux(4000)
    expect(habitableZonePlace(flux.recentVenus, 4000)).toBe('optimisticInner')
    expect(habitableZonePlace(flux.recentVenus * 1.0001, 4000)).toBe('interior')
    expect(habitableZonePlace(flux.runawayGreenhouse, 4000)).toBe('conservative')
    expect(habitableZonePlace(flux.runawayGreenhouse * 1.0001, 4000)).toBe('optimisticInner')
    expect(habitableZonePlace(flux.maximumGreenhouse, 4000)).toBe('conservative')
    expect(habitableZonePlace(flux.maximumGreenhouse * 0.9999, 4000)).toBe('optimisticOuter')
    expect(habitableZonePlace(flux.earlyMars, 4000)).toBe('optimisticOuter')
    expect(habitableZonePlace(flux.earlyMars * 0.9999, 4000)).toBe('exterior')
  })

  it("moves with the planet's mass at the inner edge only", () => {
    const s = habitableZoneFlux(5780).flux.runawayGreenhouse * 1.03 // just inside the 1 Earth-mass edge
    expect(habitableZonePlace(s, 5780)).toBe('optimisticInner')
    expect(habitableZonePlace(s, 5780, { planetMass: 5 })).toBe('conservative')
  })
})

describe('refuses', () => {
  it('a temperature, luminosity or starlight that isn\'t positive, and a mass the paper has no fit for', () => {
    expect(() => habitableZoneFlux(0)).toThrow(RangeError)
    expect(() => habitableZoneFlux(Number.NaN)).toThrow(/positive temperature/)
    expect(() => habitableZone(5000, 0)).toThrow(/positive luminosity/)
    expect(() => habitableZone(5000, Number.POSITIVE_INFINITY)).toThrow(RangeError)
    expect(() => habitableZonePlace(-1, 5000)).toThrow(/positive starlight/)
    expect(() => habitableZoneFlux(5000, { planetMass: 2 as 1 })).toThrow(/0.1, 1 and 5/)
  })
})
