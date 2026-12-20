// The sky's brightest stars, from Hipparcos (GET /stars/bright, to Hp 3). Gaia lacks nearly
// every star brighter than Hp 2 and many fainter: they saturate its detectors. So the map
// draws all of them from Hipparcos, wherever they are, as one more set of its own stars:
// - at the API's distance from the Sun (distance_from_sun), the one the star's object page
//   gives: the literature compilation's where it has one (Betelgeuse's 5.8 mas, not
//   Hipparcos's 6.55), else SIMBAD's parallax, else the most precise at 5 sigma or better.
//   Hipparcos's own parallax is only the fallback, for a star with no object;
// - with the API's estimate of the G and BP − RP Gaia would have measured
//   (photometry.gaia_estimate), so they're drawn on the field's scale.
// Gaia's own copies of those it did measure are left out of the field by sightline
// (field/loader.ts, FieldSightline): within SIGHTLINE_ARCSEC of the star, and no fainter than
// SIGHTLINE_G_SLACK past its estimated G. Hipparcos's positions are at J1991.25, Gaia DR3's
// at J2016.0 and DR4's at J2017.5, so the sightline is wide enough for the brightest stars'
// proper motions (Arcturus moves 2.3" a year: 60" by DR4's epoch). A star the nearby-stars
// catalogs hold and the map draws already is left to them.
import { heliocentric, type Vec3 } from "#/components/apps/nearby/space";
import { starColor } from "#/components/apps/nearby/stars";
import { starSize, type MapStar } from "./stars";
import type { FieldSightline } from "./field/loader";
import type { BrightStar } from "./types";

/** A parallax at least this many times its error gives the API a distance. */
export const MIN_PARALLAX_OVER_ERROR = 5;
/** How far from a bright star Gaia's copy of it may lie, arcseconds. */
export const SIGHTLINE_ARCSEC = 90;
/**
 * How much fainter than a bright star's estimated G Gaia's copy of it may be: Gaia's G for a
 * saturated star is uncertain, and Hipparcos's one star may be a pair Gaia splits.
 */
export const SIGHTLINE_G_SLACK = 1.5;

/** One of the brightest stars, where the map draws it, or why it can't. */
export type Luminary = {
  star: BrightStar;
  /** Its key among the map's stars: `hip:<HIP number>`. */
  key: string;
  /** Its name, or its HIP designation. */
  label: string;
  /** Its row in the nearby-stars table, as a map star's key (`catalog:record`), if it has one. */
  nearbyKey: string | null;
} & (
  | {
      placed: true;
      /** Heliocentric, on the map's galactic axes, pc. */
      position: Vec3;
      /** The estimates it's drawn by. */
      absG: number;
      bpRp: number;
      /** Its estimated apparent G, for finding Gaia's copy of it. */
      g: number;
    }
  | {
      placed: false;
      /** Why not, as a clause: "no catalog gives it a distance, …". */
      reason: string;
    }
);

export function brightKey(hip: number) {
  return `hip:${hip}`;
}

/** Where the map draws one of the brightest stars, or why it can't. */
export function placeBright(star: BrightStar): Luminary {
  const common = {
    star,
    key: brightKey(star.hip),
    label: star.object?.canonical_name ?? `HIP ${star.hip}`,
    nearbyKey: star.nearby_star ? `${star.nearby_star.catalog}:${star.nearby_star.record}` : null,
  };
  const distance = star.distance_from_sun;
  if (!distance) return { ...common, placed: false, reason: noDistance(star) };
  const estimate = star.photometry.gaia_estimate;
  if (!estimate?.absolute_g_mag || !estimate.g_mag) {
    return {
      ...common,
      placed: false,
      reason: "Hipparcos's colors give no estimate of its Gaia G",
    };
  }
  return {
    ...common,
    placed: true,
    position: heliocentric(star.position, distance.value),
    absG: estimate.absolute_g_mag.value,
    // Outside the relation's colors the API gives no BP − RP: drawn white, as a star with no
    // color is.
    bpRp: estimate.bp_rp?.value ?? NaN,
    g: estimate.g_mag.value,
  };
}

/** Why the API gives a star no distance from the Sun, as a clause. */
function noDistance(star: BrightStar) {
  const none = "no catalog gives it a distance";
  const { value, uncertainty } = star.parallax;
  if (!(value > 0)) return `${none}, and Hipparcos measured no positive parallax for it`;
  const poe = uncertainty?.value ? value / uncertainty.value : Infinity;
  if (poe >= MIN_PARALLAX_OVER_ERROR) return none;
  return `${none}, nor a parallax at least ${MIN_PARALLAX_OVER_ERROR} times its error (Hipparcos's is only ${poe.toFixed(1)} times)`;
}

/**
 * The bright stars the map draws, as its own stars: those placed, but for those whose row in
 * the nearby-stars table the map draws already (`drawn`, by key). `origin` is the map's
 * center, from the Sun.
 */
export function brightMapStars(
  luminaries: readonly Luminary[],
  drawn: ReadonlySet<string>,
  origin: Vec3,
): MapStar[] {
  return luminaries.flatMap((l) => {
    if (!l.placed || (l.nearbyKey !== null && drawn.has(l.nearbyKey))) return [];
    const bpRp = Number.isNaN(l.bpRp) ? null : l.bpRp;
    return [
      {
        key: l.key,
        position: [l.position[0] - origin[0], l.position[1] - origin[1], l.position[2] - origin[2]],
        color: starColor(bpRp),
        size: starSize(l.absG),
        hollow: false,
        host: false,
        uncertain: false,
        label: l.label,
        named: l.star.object !== null,
        point: { absG: l.absG, bpRp },
      },
    ];
  });
}

/** The sightlines along which the field leaves out Gaia's copies of the placed bright stars. */
export function brightSightlines(luminaries: readonly Luminary[]): FieldSightline[] {
  const radius = (SIGHTLINE_ARCSEC / 3600) * (Math.PI / 180);
  return luminaries.flatMap((l) =>
    l.placed
      ? [
          {
            direction: heliocentric(l.star.position, 1),
            radius,
            gMax: l.g + SIGHTLINE_G_SLACK,
          },
        ]
      : [],
  );
}
