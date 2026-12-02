// How the size comparison draws a planet. Nobody has seen what an exoplanet looks like, so
// the drawing is a stand-in chosen by the planet's radius alone, the one thing about its
// size that is measured: a rocky world, a Neptune-like one under deep haze, or a banded gas
// giant. Its colors and surface are illustrative, and the page says so.

/** The kinds of world a planet is drawn as. */
export type World = "rocky" | "neptune" | "giant";

/** One planet to draw. */
export interface PlanetSpec {
  world: World;
  /** Linear sRGB: the dark ground, the deep haze, or a giant's belts. */
  color: [number, number, number];
  /** The highlands, the bright clouds, or a giant's zones. */
  band: [number, number, number];
}

/**
 * Below this radius, in Earth radii, a planet is drawn as rock. Most planets smaller than
 * about 1.6 R⊕ are dense enough to be rocky; most larger ones hold a thick envelope of gas
 * (Rogers 2015, ApJ 801, 41), and few lie between the two (the radius gap near 1.5 to 2 R⊕;
 * Fulton et al. 2017, AJ 154, 109).
 */
export const ROCKY_MAX = 1.6;
/**
 * From this radius up, a gas giant: between Neptune (3.9 R⊕) and Saturn (9.1 R⊕), where
 * planets go from mostly ice and rock under a gas envelope to mostly hydrogen and helium.
 */
export const GIANT_MIN = 6;

const LOOKS: Record<World, Omit<PlanetSpec, "world">> = {
  rocky: { color: [0.16, 0.14, 0.12], band: [0.46, 0.41, 0.35] },
  neptune: { color: [0.22, 0.42, 0.72], band: [0.62, 0.78, 0.92] },
  giant: { color: [0.42, 0.27, 0.16], band: [0.86, 0.76, 0.6] },
};

/** What a planet of `radiusEarth` Earth radii is drawn as. */
export function worldOf(radiusEarth: number): World {
  if (radiusEarth < ROCKY_MAX) return "rocky";
  return radiusEarth < GIANT_MIN ? "neptune" : "giant";
}

export function planetSpec(radiusEarth: number): PlanetSpec {
  const world = worldOf(radiusEarth);
  return { world, ...LOOKS[world] };
}

/** What a planet is drawn as, in words: "a rocky world". */
export const WORLD_LABEL: Record<World, string> = {
  rocky: "a rocky world",
  neptune: "a Neptune-like world",
  giant: "a gas giant",
};
