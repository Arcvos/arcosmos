// The brightest stars in the sky on the diagram: the Hipparcos stars GET /stars/bright
// lists. Most of the stars that look brightest are luminous and far away, beyond the
// nearby-stars catalogs, and too bright for Gaia: the supergiants and the brighter giants.
// The diagram marks those from the API's estimate of their Gaia G and BP - RP, and names the
// ones the nearby-stars table already holds at their own point. They are picked for being
// bright, not for being near, so they are never counted with the nearby stars.
import { isProperName } from "#/components/apps/neighborhood/names";
import { starColor, type Rgb } from "#/components/apps/neighborhood/stars";
import type { viewDiagram } from "#/server/hr";
import { indexOfRow, rowOfKey, type Filters, type Plotted } from "./plot";

type BrightResult = Awaited<ReturnType<typeof viewDiagram>>["bright"];
export type BrightBody = Exclude<BrightResult, { error: unknown }>;
export type BrightStar = BrightBody["data"][number];

/** A parallax must be at least this many times its error for a star to be marked. */
export const MIN_PARALLAX_OVER_ERROR = 5;

/**
 * The Hipparcos magnitude under which a star counts as first magnitude: the 21 brightest,
 * from Sirius to Regulus, the names most readers know.
 */
export const FIRST_MAGNITUDE_HP = 1.5;

/** One of the brightest stars, where the diagram has it. */
export interface Luminary {
  star: BrightStar;
  hip: number;
  /** Its name, or its HIP designation. */
  label: string;
  /** Whether the name is one a reader might know, worth writing unasked. */
  named: boolean;
  /** Whether it is one of the sky's first-magnitude stars, Hp under FIRST_MAGNITUDE_HP. */
  prominent: boolean;
  bpRp: number;
  absoluteG: number;
  /** One sigma of each, magnitudes; 0 where the API gives none. */
  bpRpSigma: number;
  absoluteGSigma: number;
  distancePc: number;
  parallaxOverError: number;
  rgb: Rgb;
  /**
   * The star's own point among the plotted stars, where the nearby-stars table holds it, or
   * -1: then the diagram marks it from the Hipparcos estimate.
   */
  plotted: number;
}

export interface Brightest {
  /** Every one the diagram can place, brightest in the sky first. */
  stars: Luminary[];
  /** How many of them are marked from Hipparcos, the table not holding them. */
  marked: number;
  /** How many the API listed that the diagram can't place: no usable color, or a poor parallax. */
  unplaced: number;
}

/** Places the listed stars: on their own point in the table where it has one, else by the estimate. */
export function placeBrightest(body: BrightBody, plotted: Plotted): Brightest {
  const stars: Luminary[] = [];
  let unplaced = 0;
  for (const star of body.data) {
    const label = star.object?.canonical_name ?? `HIP ${star.hip}`;
    const named = star.object !== null && isProperName(star.object.canonical_name);
    const prominent = star.photometry.hp_mag.value < FIRST_MAGNITUDE_HP;
    const sigma = star.parallax.uncertainty?.value ?? 0;
    const parallaxOverError = sigma > 0 ? star.parallax.value / sigma : Infinity;
    const row = star.nearby_star
      ? rowOfKey(plotted.all, `${star.nearby_star.catalog}:${star.nearby_star.record}`)
      : -1;
    const index = row < 0 ? -1 : indexOfRow(plotted, row);
    if (index >= 0) {
      stars.push({
        star,
        hip: star.hip,
        label,
        named,
        prominent,
        bpRp: plotted.bpRp[index],
        absoluteG: plotted.absoluteG[index],
        bpRpSigma: 0,
        absoluteGSigma: 0,
        distancePc: plotted.distance[index],
        parallaxOverError: plotted.parallaxOverError[index],
        rgb: [plotted.rgb[index * 3], plotted.rgb[index * 3 + 1], plotted.rgb[index * 3 + 2]],
        plotted: index,
      });
      continue;
    }
    const estimate = star.photometry.gaia_estimate;
    const color = estimate?.bp_rp;
    const magnitude = estimate?.absolute_g_mag;
    const distance = star.distance_from_sun;
    if (!color || !magnitude || !distance || parallaxOverError < MIN_PARALLAX_OVER_ERROR) {
      unplaced++;
      continue;
    }
    stars.push({
      star,
      hip: star.hip,
      label,
      named,
      prominent,
      bpRp: color.value,
      absoluteG: magnitude.value,
      bpRpSigma: color.uncertainty?.value ?? 0,
      absoluteGSigma: magnitude.uncertainty?.value ?? 0,
      distancePc: distance.value,
      parallaxOverError,
      rgb: starColor(color.value),
      plotted: -1,
    });
  }
  return { stars, marked: stars.filter((s) => s.plotted < 0).length, unplaced };
}

/**
 * The ones the filters show. One on its own point follows that point (`mask`). A marked one
 * passes the distance and parallax filters as a nearby star does; all are naked-eye stars.
 */
export function shownBrightest(brightest: Brightest, filters: Filters, mask: Uint8Array) {
  return brightest.stars.filter((s) =>
    s.plotted >= 0
      ? mask[s.plotted] === 1
      : (filters.maxDistancePc === null || s.distancePc <= filters.maxDistancePc) &&
        s.parallaxOverError >= filters.minParallaxOverError,
  );
}

/** The star that is an object, by its id, or null. */
export function brightOfObject(brightest: Brightest, objectId: string) {
  return brightest.stars.find((s) => s.star.object?.id === objectId) ?? null;
}
