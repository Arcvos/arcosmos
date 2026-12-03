// How the size comparison draws a planet. Nobody has seen what an exoplanet looks like, so
// the drawing is a stand-in chosen by the planet's radius alone, the one thing about its
// size that is measured: a rocky world, a Neptune-like one under deep haze, or a banded gas
// giant. Its colors and surface are illustrative, and the page says so.
//
// The Sun's planets (the Solar System compilation's) are drawn as flattened as their polar
// radius makes them. Mercury, Earth, Mars and Jupiter wear NASA's global maps of them
// (frontend/scripts/build-planet-maps.py, public/planets/). Venus and Uranus show nearly
// featureless faces in visible light, and are drawn so. No NASA map of Saturn or Neptune
// exists in visible light, so their bands and clouds are the stand-in's, in their colors.
import type { ObjectData } from "#/components/apps/lookup/types";

/** The kinds of world a planet is drawn as. */
export type World = "rocky" | "neptune" | "giant";

/** A global map to wrap a planet in: simple cylindrical, north up, east to the right. */
export interface PlanetMap {
  url: string;
  /** What it is, for the card: "Cassini's Best Maps of Jupiter (PIA07782)". */
  title: string;
  credit: string;
  /** Its page, where the credit comes from. */
  page: string;
  /** How much brighter to draw it than its pixels, for a map exposed darker than the planet looks. */
  gain: number;
}

/** What the drawing of one of the Sun's planets shows of its face. */
export type Face = "map" | "featureless" | "stand-in";

/** One planet to draw. */
export interface PlanetSpec {
  world: World;
  /** Linear sRGB: the dark ground, the deep haze, or a giant's belts. */
  color: [number, number, number];
  /** The highlands, the bright clouds, or a giant's zones. */
  band: [number, number, number];
  /** The glow of its atmosphere at the lit limb, linear sRGB; null without one. */
  air: [number, number, number] | null;
  /** 1 − polar / equatorial radius: 0 for a sphere, about 0.1 for Saturn. */
  flattening: number;
  /** One of the Sun's planets, in colors close to its own. */
  solar: boolean;
  /** Its global map, drawn in place of the stand-in's surface once loaded. */
  map: PlanetMap | null;
  /** For one of the Sun's planets, what its drawing shows of its face. */
  face: Face | null;
}

/** The catalog the Sun's planets come from (ingest/curated/solar_system.toml). */
export const SOLAR_SYSTEM = "solar-system";

const NASA_MAPS: Record<string, PlanetMap> = {
  Mercury: {
    url: "/planets/mercury.jpg",
    title: "MESSENGER's “A Global View from Orbit” (PIA15063), from monochrome images",
    credit:
      "NASA/Johns Hopkins University Applied Physics Laboratory/Carnegie Institution of Washington",
    page: "https://science.nasa.gov/photojournal/a-global-view-from-orbit/",
    gain: 1.4,
  },
  Earth: {
    url: "/planets/earth.jpg",
    title: "Blue Marble, the MODIS mosaic of land, ocean and ice (SVS 2915), without clouds",
    credit: "NASA Goddard Space Flight Center Scientific Visualization Studio",
    page: "https://svs.gsfc.nasa.gov/2915",
    gain: 1,
  },
  Mars: {
    url: "/planets/mars.jpg",
    title: "NASA 3D Resources' map of Mars, from Viking images processed at the USGS",
    credit: "NASA/Jet Propulsion Laboratory & Caltech",
    page: "https://science.nasa.gov/3d-resources/mars",
    gain: 1,
  },
  Jupiter: {
    url: "/planets/jupiter.jpg",
    title: "Cassini's Best Maps of Jupiter (PIA07782), in colors close to the eye's",
    credit: "NASA/JPL/Space Science Institute",
    page: "https://science.nasa.gov/photojournal/cassinis-best-maps-of-jupiter-cylindrical-map/",
    gain: 1,
  },
};

/**
 * The Sun's planets, by name: the kind of surface drawn and colors near each one's as seen
 * from space (linear sRGB), the glow of its air, and what its face shows. A mapped planet's
 * colors are only drawn until its map loads.
 */
const SOLAR_LOOKS: Record<string, Pick<PlanetSpec, "world" | "color" | "band" | "air" | "face">> = {
  Mercury: {
    world: "rocky",
    color: [0.2, 0.19, 0.18],
    band: [0.46, 0.44, 0.41],
    air: null,
    face: "map",
  },
  Venus: {
    world: "neptune",
    color: [0.72, 0.6, 0.38],
    band: [0.8, 0.69, 0.47],
    air: [0.9, 0.8, 0.55],
    face: "featureless",
  },
  Earth: {
    world: "neptune",
    color: [0.04, 0.12, 0.36],
    band: [0.95, 0.96, 0.98],
    air: [0.35, 0.55, 1],
    face: "map",
  },
  Mars: {
    world: "rocky",
    color: [0.33, 0.12, 0.05],
    band: [0.7, 0.38, 0.2],
    air: null,
    face: "map",
  },
  Jupiter: {
    world: "giant",
    color: [0.45, 0.28, 0.17],
    band: [0.88, 0.8, 0.66],
    air: [0.8, 0.74, 0.62],
    face: "map",
  },
  Saturn: {
    world: "giant",
    color: [0.68, 0.56, 0.36],
    band: [0.93, 0.86, 0.67],
    air: [0.9, 0.82, 0.6],
    face: "stand-in",
  },
  Uranus: {
    world: "neptune",
    color: [0.46, 0.74, 0.8],
    band: [0.55, 0.8, 0.84],
    air: [0.6, 0.85, 0.9],
    face: "featureless",
  },
  Neptune: {
    world: "neptune",
    color: [0.1, 0.24, 0.75],
    band: [0.55, 0.7, 0.95],
    air: [0.4, 0.6, 1],
    face: "stand-in",
  },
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
 * What to draw a planet as: one of the Sun's by its name, in its own colors, flattened as
 * published, and in NASA's map of it where there is one; any other by its radius
 * (`radiusEarth`, in Earth radii), in made-up colors, with a glow of air unless it's rock.
 */
export function planetSpec(
  object: Pick<ObjectData, "canonical_name" | "sources" | "measurements">,
  radiusEarth: number,
): PlanetSpec {
  const own = isSolarPlanet(object) ? SOLAR_LOOKS[object.canonical_name] : undefined;
  if (own) {
    return {
      ...own,
      flattening: flatteningOf(object),
      solar: true,
      map: NASA_MAPS[object.canonical_name] ?? null,
    };
  }
  const world = worldOf(radiusEarth);
  const { color, band } = LOOKS[world];
  const air: PlanetSpec["air"] =
    world === "rocky"
      ? null
      : ([0, 1, 2].map((i) => color[i] / 4 + (band[i] * 3) / 4) as [number, number, number]);
  return { world, color, band, air, flattening: 0, solar: false, map: null, face: null };
}

/** What a planet is drawn as, in words: "a rocky world". */
export const WORLD_LABEL: Record<World, string> = {
  rocky: "a rocky world",
  neptune: "a Neptune-like world",
  giant: "a gas giant",
};
