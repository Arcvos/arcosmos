// The habitable zone: the range of distances from a star where a planet with an Earth-like
// atmosphere could keep liquid water on its surface, by Kopparapu et al. 2014 (ApJL 787, L29,
// "Habitable Zones around Main-sequence Stars: Dependence on Planetary Mass"), the model
// most habitable-zone work quotes.
//
// Each edge is a starlight, S_eff, in units of what Earth receives (S_earth), fitted as a
// polynomial in the star's effective temperature:
//
//   S_eff = S_eff_sun + a T + b T^2 + c T^3 + d T^4,   T = T_eff - 5780 K
//
// and its distance follows from the star's luminosity, d = sqrt((L / L_sun) / S_eff) au. A
// cooler star's light is redder, which a planet's atmosphere reflects less of, so its zone
// sits at less starlight than a hotter star's: the zone moves with the star, in both
// luminosity and temperature.
//
// Four edges, inner to outer:
// - recent Venus, the optimistic inner edge: Venus seems to have had no surface water for
//   the last billion years, when the Sun gave it this much light;
// - the runaway greenhouse, the conservative inner edge: the ocean evaporates;
// - the maximum greenhouse, the conservative outer edge: more CO2 cools rather than warms;
// - early Mars, the optimistic outer edge: Mars seems to have had water 3.8 billion years
//   ago, when the Sun gave it this much light.
// Only the runaway greenhouse depends on the planet's mass: the paper fits it for 0.1, 1 and
// 5 Earth masses (a heavier planet's thicker atmosphere holds its water at more light).
//
// The fits hold for stars of 2600 to 7200 K. A star outside that range is given the edges
// of the nearest end, and the result says so (`clamped`), so a page can say so too.
//
// A zone is a model's answer, not a measurement: a planet in it may have no water, no
// atmosphere, or an orbit that carries it out of the zone.

/** An edge of the habitable zone, inner to outer as listed in HABITABLE_ZONE_LIMITS. */
export type HabitableZoneLimit = 'recentVenus' | 'runawayGreenhouse' | 'maximumGreenhouse' | 'earlyMars'

/** The edges, inner (most starlight) to outer. */
export const HABITABLE_ZONE_LIMITS: readonly HabitableZoneLimit[] = [
  'recentVenus', 'runawayGreenhouse', 'maximumGreenhouse', 'earlyMars',
]

/** The planet masses, in Earth masses, the paper fits the runaway greenhouse for. */
export type RunawayGreenhouseMass = 0.1 | 1 | 5

/** Where a planet's starlight puts it, inner to outer. */
export type HabitableZonePlace =
  /** More starlight than the recent-Venus edge: too much light for surface water. */
  | 'interior'
  /** Between the recent-Venus and runaway-greenhouse edges: only in the optimistic zone. */
  | 'optimisticInner'
  /** Between the runaway-greenhouse and maximum-greenhouse edges: the conservative zone. */
  | 'conservative'
  /** Between the maximum-greenhouse and early-Mars edges: only in the optimistic zone. */
  | 'optimisticOuter'
  /** Less starlight than the early-Mars edge: too little light for surface water. */
  | 'exterior'

type Coefficients = readonly [sEffSun: number, a: number, b: number, c: number, d: number]

/**
 * Kopparapu et al. 2014, Table 1: each edge's S_eff_sun and its coefficients a, b, c and d,
 * for T = T_eff - 5780 K. The runaway greenhouse's are by planet mass.
 */
export const KOPPARAPU_2014 = {
  bibcode: '2014ApJ...787L..29K',
  /** The effective temperatures, in K, the fits hold for. */
  temperatureRange: [2600, 7200] as const,
  /** T_eff, in K, at which each edge's starlight is its S_eff_sun. */
  referenceTemperature: 5780,
  recentVenus: [1.776, 2.136e-4, 2.533e-8, -1.332e-11, -3.097e-15] as Coefficients,
  runawayGreenhouse: {
    0.1: [0.99, 1.209e-4, 1.404e-8, -7.418e-12, -1.713e-15] as Coefficients,
    1: [1.107, 1.332e-4, 1.58e-8, -8.308e-12, -1.931e-15] as Coefficients,
    5: [1.188, 1.433e-4, 1.707e-8, -8.968e-12, -2.084e-15] as Coefficients,
  },
  maximumGreenhouse: [0.356, 6.171e-5, 1.698e-9, -3.198e-12, -5.575e-16] as Coefficients,
  earlyMars: [0.32, 5.547e-5, 1.526e-9, -2.874e-12, -5.011e-16] as Coefficients,
} as const

export interface HabitableZoneOptions {
  /**
   * The planet's mass in Earth masses, for the runaway-greenhouse edge: 0.1, 1 (the
   * default) or 5, the masses the paper fits. The other edges don't depend on it.
   */
  planetMass?: RunawayGreenhouseMass
}

/** A star's habitable zone as starlight: what a planet receives at each edge. */
export interface HabitableZoneFlux {
  model: 'kopparapu_2014'
  /** The effective temperature used, in K: the star's, or the nearest end of the fits' range. */
  temperature: number
  /** Whether the star's temperature was outside 2600 to 7200 K, and the nearest end was used. */
  clamped: boolean
  planetMass: RunawayGreenhouseMass
  /** The starlight at each edge, in S_earth (what Earth receives from the Sun). */
  flux: Record<HabitableZoneLimit, number>
}

/** A star's habitable zone as distances, with the starlight they come from. */
export interface HabitableZone extends HabitableZoneFlux {
  /** The star's luminosity, in L_sun, as given. */
  luminosity: number
  /** Each edge's distance from the star, in au. */
  distance: Record<HabitableZoneLimit, number>
}

function positive(name: string, value: number): void {
  if (!(Number.isFinite(value) && value > 0)) {
    throw new RangeError(`A habitable zone needs a positive ${name}, not ${value}`)
  }
}

function sEff([sEffSun, a, b, c, d]: Coefficients, temperature: number): number {
  const t = temperature - KOPPARAPU_2014.referenceTemperature
  return sEffSun + t * (a + t * (b + t * (c + t * d)))
}

/**
 * The starlight at each edge of the habitable zone of a star of this effective temperature
 * (K), in S_earth: Kopparapu et al. 2014. A temperature outside 2600 to 7200 K is clamped to
 * the nearest end, and `clamped` says so. Throws for a temperature that isn't positive.
 */
export function habitableZoneFlux(temperatureK: number, options: HabitableZoneOptions = {}): HabitableZoneFlux {
  positive('temperature', temperatureK)
  const planetMass = options.planetMass ?? 1
  const runaway = KOPPARAPU_2014.runawayGreenhouse[planetMass]
  if (!runaway) throw new RangeError(`The runaway greenhouse is fitted for 0.1, 1 and 5 Earth masses, not ${planetMass}`)
  const [low, high] = KOPPARAPU_2014.temperatureRange
  const temperature = Math.min(high, Math.max(low, temperatureK))
  return {
    model: 'kopparapu_2014',
    temperature,
    clamped: temperature !== temperatureK,
    planetMass,
    flux: {
      recentVenus: sEff(KOPPARAPU_2014.recentVenus, temperature),
      runawayGreenhouse: sEff(runaway, temperature),
      maximumGreenhouse: sEff(KOPPARAPU_2014.maximumGreenhouse, temperature),
      earlyMars: sEff(KOPPARAPU_2014.earlyMars, temperature),
    },
  }
}

/**
 * The habitable zone of a star of this effective temperature (K) and luminosity (L_sun): each
 * edge's starlight, and its distance from the star in au, sqrt(L / S_eff). The temperature is
 * clamped as in habitableZoneFlux. Throws for a temperature or luminosity that isn't positive.
 */
export function habitableZone(
  temperatureK: number, luminositySun: number, options: HabitableZoneOptions = {},
): HabitableZone {
  positive('luminosity', luminositySun)
  const zone = habitableZoneFlux(temperatureK, options)
  const at = (limit: HabitableZoneLimit) => Math.sqrt(luminositySun / zone.flux[limit])
  return {
    ...zone,
    luminosity: luminositySun,
    distance: {
      recentVenus: at('recentVenus'),
      runawayGreenhouse: at('runawayGreenhouse'),
      maximumGreenhouse: at('maximumGreenhouse'),
      earlyMars: at('earlyMars'),
    },
  }
}

/**
 * Where a planet receiving this much starlight (S_earth) from a star of this effective
 * temperature (K) sits against the star's habitable zone. An edge's own starlight counts as
 * inside the zone it bounds. The temperature is clamped as in habitableZoneFlux. Throws for a
 * starlight or temperature that isn't positive.
 */
export function habitableZonePlace(
  fluxSEarth: number, temperatureK: number, options: HabitableZoneOptions = {},
): HabitableZonePlace {
  positive('starlight', fluxSEarth)
  const { flux } = habitableZoneFlux(temperatureK, options)
  if (fluxSEarth > flux.recentVenus) return 'interior'
  if (fluxSEarth > flux.runawayGreenhouse) return 'optimisticInner'
  if (fluxSEarth >= flux.maximumGreenhouse) return 'conservative'
  if (fluxSEarth >= flux.earlyMars) return 'optimisticOuter'
  return 'exterior'
}
