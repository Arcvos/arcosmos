// How the size comparison draws a planet. Nobody has seen what an exoplanet looks like, so
// the drawing is a stand-in chosen by the planet's radius alone, the one thing about its
// size that is measured: a rocky world, a Neptune-like one under deep haze, or a banded gas
// giant. Its colors and surface are illustrative, and the page says so. The Sun's planets
// (the Solar System compilation's) are drawn in colors close to their own, and as flattened
// as their polar radius makes them; their surfaces are still the stand-ins'.
import type { ObjectData } from "#/components/apps/lookup/types";

/** The kinds of world a planet is drawn as. */
export type World = "rocky" | "neptune" | "giant";

/** One planet to draw. */
export interface PlanetSpec {
  world: World;
  /** Linear sRGB: the dark ground, the deep haze, or a giant's belts. */
  color: [number, number, number];
  /** The highlands, the bright clouds, or a giant's zones. */
  band: [number, number, number];
  /** 1 − polar / equatorial radius: 0 for a sphere, about 0.1 for Saturn. */
  flattening: number;
  /** One of the Sun's planets, in colors close to its own. */
  solar: boolean;
}

/** The catalog the Sun's planets come from (ingest/curated/solar_system.toml). */
export const SOLAR_SYSTEM = "solar-system";

/**
 * The Sun's planets, by name: the kind of surface drawn and colors near each one's as seen
 * from space (linear sRGB). Earth's haze is its ocean and its bright patches clouds.
 */
const SOLAR_LOOKS: Record<string, Pick<PlanetSpec, "world" | "color" | "band">> = {
  Mercury: { world: "rocky", color: [0.2, 0.19, 0.18], band: [0.46, 0.44, 0.41] },
  Venus: { world: "neptune", color: [0.72, 0.6, 0.38], band: [0.95, 0.88, 0.7] },
  Earth: { world: "neptune", color: [0.04, 0.12, 0.36], band: [0.95, 0.96, 0.98] },
  Mars: { world: "rocky", color: [0.33, 0.12, 0.05], band: [0.7, 0.38, 0.2] },
  Jupiter: { world: "giant", color: [0.45, 0.28, 0.17], band: [0.88, 0.8, 0.66] },
  Saturn: { world: "giant", color: [0.68, 0.56, 0.36], band: [0.93, 0.86, 0.67] },
  Uranus: { world: "neptune", color: [0.46, 0.74, 0.8], band: [0.72, 0.9, 0.92] },
  Neptune: { world: "neptune", color: [0.1, 0.24, 0.75], band: [0.55, 0.7, 0.95] },
};

/** Whether `object` is one of the Sun's planets, from the Solar System compilation. */
export function isSolarPlanet(object: Pick<ObjectData, "sources">) {
  return object.sources.some((s) => s.catalog === SOLAR_SYSTEM);
}

/** How flattened a planet is drawn: from its published equatorial and polar radii, else 0. */
export function flatteningOf(object: Pick<ObjectData, "measurements">) {
  const km = (quantity: string) =>
    object.measurements.find(
      (m): m is typeof m & { value: number } =>
        m.quantity === quantity && m.unit === "km" && typeof m.value === "number" && m.value > 0,
    )?.value;
  const equatorial = km("equatorial_radius");
  const polar = km("polar_radius");
  return equatorial && polar && polar < equatorial ? 1 - polar / equatorial : 0;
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

const LOOKS: Record<World, Pick<PlanetSpec, "color" | "band">> = {
  rocky: { color: [0.16, 0.14, 0.12], band: [0.46, 0.41, 0.35] },
  neptune: { color: [0.22, 0.42, 0.72], band: [0.62, 0.78, 0.92] },
  giant: { color: [0.42, 0.27, 0.16], band: [0.86, 0.76, 0.6] },
};

/** What a planet of `radiusEarth` Earth radii is drawn as. */
export function worldOf(radiusEarth: number): World {
  if (radiusEarth < ROCKY_MAX) return "rocky";
  return radiusEarth < GIANT_MIN ? "neptune" : "giant";
}

/**
 * What to draw a planet as: one of the Sun's by its name, in its own colors and flattened
 * as published; any other by its radius (`radiusEarth`, in Earth radii), in made-up ones.
 */
export function planetSpec(
  object: Pick<ObjectData, "canonical_name" | "sources" | "measurements">,
  radiusEarth: number,
): PlanetSpec {
  const own = isSolarPlanet(object) ? SOLAR_LOOKS[object.canonical_name] : undefined;
  if (own) return { ...own, flattening: flatteningOf(object), solar: true };
  const world = worldOf(radiusEarth);
  return { world, ...LOOKS[world], flattening: 0, solar: false };
}

/** What a planet is drawn as, in words: "a rocky world". */
export const WORLD_LABEL: Record<World, string> = {
  rocky: "a rocky world",
  neptune: "a Neptune-like world",
  giant: "a gas giant",
};
