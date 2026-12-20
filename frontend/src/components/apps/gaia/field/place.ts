// Where the Gaia field's octree placed a source, worked out from its record as the API gives it
// (GET /catalogs/{gaia-dr3|gaia-dr4}/records/{source_id}), so a star searched for by name can
// be found in the octree (FieldLoader.find) and flown to. The rules are the build's
// (ingest/src/arcosmos_ingest/gaia_slice.py and gaia_octree.py), and place.test.ts holds them:
//
// - Gaia DR3: at 1000 / parallax, where the parallax is at least `min_parallax_over_error`
//   times its error.
// - Gaia DR4: at 1000 / (parallax - tentative_parallax_bias) where that is at least
//   `min_parallax_over_error` times parallax_error and ESA doesn't flag the astrometry as
//   unreliable; else at GSP-Phot's model distance, distance_gspphot, unless DSC-Combmod
//   classes the source as a quasar or a galaxy (GSP-Phot fits every source as a star). A
//   source whose parallax is good enough places it, even beyond the octree's reach.
//
// Either way, nothing beyond the octree's `max_distance_pc`.
import { distanceModulusPc } from "@arcosmos/astronomy";
import { heliocentric, type Vec3 } from "#/components/apps/nearby/space";
import type { FieldSample } from "./octree";

/** One column of a record, as GET /catalogs/{id}/records/{key} gives it. */
export interface RecordColumn {
  name: string;
  value: string | number | boolean | null;
}

/** Above this, DSC-Combmod classes a source as a quasar or a galaxy (gaia_slice.py). */
const CLASS_PROBABILITY_MIN = 0.5;
/** The octrees' default, when an index doesn't give its cut. */
const DEFAULT_MIN_POE = 5;

export type FieldPlacement =
  | {
      placed: true;
      /** From the Sun, pc. */
      distancePc: number;
      /** Placed by GSP-Phot's model distance, not the parallax. */
      byModel: boolean;
      /** Heliocentric, on the map's galactic axes, pc: where the octree holds it. */
      position: Vec3;
      /** As the octree computes it: G + 5 − 5 log10(d / pc). Null without a G. */
      absG: number | null;
    }
  | {
      placed: false;
      /** Why not, as a clause: "its parallax is under 5 times its error". */
      reason: string;
    };

/** Where the octree placed the source whose record this is, or why it holds none there. */
export function placeInField(
  columns: readonly RecordColumn[],
  sample: FieldSample,
): FieldPlacement {
  const value = (name: string) => columns.find((c) => c.name === name)?.value ?? null;
  const number = (name: string) => {
    const v = value(name);
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const ra = number("ra");
  const dec = number("dec");
  if (ra === null || dec === null) return { placed: false, reason: "its record has no position" };
  const minPoe = sample.minParallaxOverError ?? DEFAULT_MIN_POE;
  const reach = sample.maxDistancePc;
  const within = (d: number) => reach === null || d <= reach;
  const beyond = (d: number, by: string) =>
    `${by} puts it ${Math.round(d).toLocaleString("en-US")} pc from the Sun, beyond the ${reach?.toLocaleString("en-US")} pc the map holds`;

  const parallax = number("parallax");
  const error = number("parallax_error");
  let distance: number | null = null;
  let byModel = false;
  if (!sample.modelDistances) {
    if (parallax === null || error === null) {
      return { placed: false, reason: `${sample.release} measured no parallax for it` };
    }
    if (!(parallax / error >= minPoe)) {
      return {
        placed: false,
        reason: `its parallax is under ${minPoe} times its error, too uncertain to place it`,
      };
    }
    distance = 1000 / parallax;
    if (!within(distance)) return { placed: false, reason: beyond(distance, "Its parallax") };
  } else {
    const bias = number("tentative_parallax_bias");
    const corrected = parallax !== null && bias !== null ? parallax - bias : null;
    const unreliable = value("unreliable_astrometry") === true;
    const good = corrected !== null && error !== null && corrected / error >= minPoe && !unreliable;
    if (good) {
      distance = 1000 / corrected;
      if (!within(distance)) return { placed: false, reason: beyond(distance, "Its parallax") };
    } else {
      const model = number("distance_gspphot");
      const extragalactic =
        (number("classprob_dsc_combmod_quasar") ?? 0) > CLASS_PROBABILITY_MIN ||
        (number("classprob_dsc_combmod_galaxy") ?? 0) > CLASS_PROBABILITY_MIN;
      const parallaxShort = unreliable
        ? "ESA flags its astrometry as unreliable"
        : parallax === null
          ? `${sample.release} measured no parallax for it`
          : `its parallax is under ${minPoe} times its error`;
      if (model === null || !(model > 0)) {
        return { placed: false, reason: `${parallaxShort}, and GSP-Phot gives it no distance` };
      }
      if (extragalactic) {
        return {
          placed: false,
          reason: `${parallaxShort}, and ${sample.release} classes it as a quasar or a galaxy, which GSP-Phot's distance (fitted as for a star) doesn't place`,
        };
      }
      if (!within(model)) return { placed: false, reason: beyond(model, "GSP-Phot's distance") };
      distance = model;
      byModel = true;
    }
  }
  const g = number("phot_g_mean_mag");
  return {
    placed: true,
    distancePc: distance,
    byModel,
    position: heliocentric({ ra, dec }, distance),
    absG: g === null ? null : g - distanceModulusPc(distance),
  };
}
