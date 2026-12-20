// What the Gaia map draws for each of its own stars, from the API's values. Positions are the
// API's: each star's published position, at its distance from the Sun (1000 / parallax, which
// the API derives), turned to face the galactic plane (nearby/space.ts) and moved so the center
// is at the origin. Colors (nearby/stars.ts) and sizes are only a picture of the photometry:
// the values themselves are printed elsewhere, as the API gives them.
import { heliocentric, type Vec3 } from "#/components/apps/nearby/space";
import {
  bpRpForTemperature,
  colorTemperatureFromGRp,
  parallaxIsPoor,
  starColor,
  starKey,
  starName,
  type Rgb,
} from "#/components/apps/nearby/stars";
import type { NearbyCenter, NearbyStar } from "#/components/apps/nearby/types";

/** Radius in CSS pixels drawn for a star without G, between a dwarf's and a bright star's. */
export const UNKNOWN_SIZE = 4.2;

/** The radii a star is drawn at, CSS pixels, at the map's starting distance (map.ts, radiusOf). */
export const MIN_SIZE = 1.6;
export const MAX_SIZE = 6.8;

/**
 * Every star's radius on screen is its size times this (starlayer/crowd.ts, radiusAt), so the
 * map can be drawn larger or smaller without changing which stars are larger than which, or
 * what a size means to the crowd's fading and the flares.
 */
export const STAR_SCALE = 1.5;

/** A star's radius in CSS pixels from its absolute G: luminous stars larger, on a log scale like magnitudes. */
export function starSize(absoluteG: number | null) {
  if (absoluteG === null) return UNKNOWN_SIZE;
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, MIN_SIZE + 0.32 * (15.5 - absoluteG)));
}

/** A star as the map draws it. */
export interface MapStar {
  key: string;
  /** Parsecs from the center, galactic axes. */
  position: Vec3;
  color: Rgb;
  /** Radius in CSS pixels at the camera's own distance. */
  size: number;
  /** No G, Gaia's or CNS5's from Hipparcos, so its brightness is unknown: drawn as an open circle. */
  hollow: boolean;
  /** Has planets in the NASA Exoplanet Archive. */
  host: boolean;
  /** Parallax error over 20%: drawn faint, with a dashed outline. */
  uncertain: boolean;
  label: string;
  /** Has an Arcosmos object, whose name `label` is; else `label` is a designation. */
  named: boolean;
  /**
   * Drawn as a point of light, as the Gaia field draws its stars (starlayer/psf.ts): by its
   * absolute G, and its BP − RP (or one with the same temperature, for a star whose only color
   * is G − RP from Hipparcos). None for a star with no G, which isn't drawn.
   */
  point?: { absG: number; bpRp: number | null };
  /** A Gaia field star (field/pick.ts), which the field draws: the map only rings and names it. */
  field?: boolean;
}

/** The center's place relative to the Sun. */
export function centerPosition(center: NearbyCenter): Vec3 {
  return heliocentric(center.position, center.distance_from_sun.value);
}

export function toMapStars(stars: NearbyStar[], center: NearbyCenter): MapStar[] {
  const origin = centerPosition(center);
  return stars.map((star) => {
    const p = heliocentric(star.position, star.distance_from_sun.value);
    const key = starKey(star);
    const ph = star.photometry;
    // Gaia's absolute G, else, for the bright stars Gaia lacks, CNS5's from Hipparcos.
    const absG = ph.absolute_g_mag?.value ?? ph.absolute_g_mag_from_hip?.value ?? null;
    return {
      key,
      position: [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]],
      // Gaia's color and brightness, else, for the bright stars Gaia lacks, CNS5's from Hipparcos.
      color: starColor(ph.bp_rp?.value ?? null, ph.g_rp_from_hip?.value ?? null),
      size: starSize(absG),
      ...(absG !== null && {
        point: {
          absG,
          bpRp:
            ph.bp_rp?.value ??
            (ph.g_rp_from_hip
              ? bpRpForTemperature(colorTemperatureFromGRp(ph.g_rp_from_hip.value))
              : null),
        },
      }),
      hollow: ph.g_mag === null && ph.g_mag_from_hip === null,
      host: star.planet_count > 0,
      uncertain: parallaxIsPoor(star),
      label: starName(star),
      named: star.object !== null,
    };
  });
}
