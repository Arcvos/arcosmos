// The magnitudes instrument's stars: the stars that look brightest in our sky and the stars
// nearest the Sun, made one list from the API's two answers (server/magnitudes.ts). A star in
// both lists (Sirius, say) is one star, drawn once.
//
// Every star is given in one band, Gaia's G, so magnitudes compare. Where Gaia measured a
// star, its G is Gaia's; the stars too bright for Gaia have a G estimated from Hipparcos's
// photometry instead, either CNS5's (the nearby-stars table's `g_mag_from_hip`) or the API's
// (`gaia_estimate`, Riello et al. 2021), and each says which. A star's distance and absolute G
// come from the same row as its G, so the three always agree.
import { q } from "@arcosmos/astronomy";
import { oneSigma } from "#/components/apps/format";
import { designation, starColor, type Rgb } from "#/components/apps/nearby/stars";
import type { viewMagnitudes } from "#/server/magnitudes";

/** How many stars each list holds: the brightest in the sky, and the nearest to the Sun. */
export const LIST_SIZE = 20;

type Answers = Awaited<ReturnType<typeof viewMagnitudes>>;
type Ok<T> = Exclude<T, { error: unknown }>;
export type BrightBody = Ok<Answers["brightest"]>;
export type NearBody = Ok<Answers["nearest"]>;
export type BrightRow = BrightBody["data"][number];
export type NearRow = NearBody["data"][number];

/** The two lists. */
export type Group = "brightest" | "nearest";

/**
 * Where a star's G comes from: Gaia's own measurement, CNS5's estimate from Hipparcos, or the
 * API's estimate from Hipparcos (`gaia_estimate`).
 */
export type GSource = "gaia" | "cns5" | "estimate";

/** A value with its one-sigma error, if one is known. */
export interface Known {
  value: number;
  error: number | null;
}

/** A star as the instrument draws it. */
export interface MagStar {
  /** Its row: `hip:<n>` for a Hipparcos star, else the nearby table's `<catalog>:<record>`. */
  key: string;
  name: string;
  objectId: string | null;
  /** Its place in the brightest stars' list, from 1, or null where it isn't in it. */
  brightRank: number | null;
  /** Its place in the nearest stars' list, from 1, or null where it isn't in it. */
  nearRank: number | null;
  /** How bright it looks, in G: as published, or null where the catalog gives none. */
  g: Known | null;
  gSource: GSource | null;
  /** How bright it would look from 10 parsecs, in G: derived by the API. */
  absG: Known | null;
  /** Its distance from the Sun, derived by the API, in parsecs and light-years. */
  pc: Known;
  ly: Known;
  /** For a star of the brightest list, Hipparcos's own magnitude, Hp, as published. */
  hp: Known | null;
  /** Its color on screen: a picture of its BP − RP, not a value. */
  color: Rgb;
}

/** Light-years in a parsec, from the package's units. */
const LY_PER_PC = q(1, "pc").to("ly").value;

/** A distance in parsecs, as the API gives it, in both units. */
function distanceOf(m: Parameters<typeof oneSigma>[0] & { value: number }): {
  pc: Known;
  ly: Known;
} {
  const error = oneSigma(m);
  return {
    pc: { value: m.value, error },
    ly: { value: m.value * LY_PER_PC, error: error === null ? null : error * LY_PER_PC },
  };
}

/** A magnitude as the API gives it, with its error, if it has one. */
function magOf(m: { value: number; uncertainty: { value: number } | null } | null): Known | null {
  return m ? { value: m.value, error: m.uncertainty?.value ?? null } : null;
}

const nearKey = (row: NearRow) => `${row.source.catalog}:${row.source.record}`;

/** A row of the nearby-stars table as a star. */
function nearStar(row: NearRow, rank: number): MagStar {
  const p = row.photometry;
  const gaia = magOf(p.g_mag);
  const hip = magOf(p.g_mag_from_hip);
  const { pc, ly } = distanceOf(row.distance_from_sun);
  return {
    key: nearKey(row),
    name: row.object?.canonical_name ?? designation(row.designations),
    objectId: row.object?.id ?? null,
    brightRank: null,
    nearRank: rank,
    g: gaia ?? hip,
    gSource: gaia ? "gaia" : hip ? "cns5" : null,
    absG: gaia ? magOf(p.absolute_g_mag) : magOf(p.absolute_g_mag_from_hip),
    pc,
    ly,
    hp: null,
    color: starColor(p.bp_rp?.value ?? null, p.g_rp_from_hip?.value ?? null),
  };
}

/** A Hipparcos star as a star, or null where the API places it at no distance. */
function brightStar(row: BrightRow, rank: number): MagStar | null {
  if (!row.distance_from_sun) return null;
  const estimate = row.photometry.gaia_estimate;
  const { pc, ly } = distanceOf(row.distance_from_sun);
  return {
    key: `hip:${row.hip}`,
    name: row.object?.canonical_name ?? `HIP ${row.hip}`,
    objectId: row.object?.id ?? null,
    brightRank: rank,
    nearRank: null,
    g: magOf(estimate?.g_mag ?? null),
    gSource: estimate ? "estimate" : null,
    absG: magOf(estimate?.absolute_g_mag ?? null),
    pc,
    ly,
    hp: magOf(row.photometry.hp_mag),
    color: starColor(estimate?.bp_rp?.value ?? null),
  };
}

/** The stars, and the names of any of the brightest the API places at no distance. */
export interface Stars {
  stars: MagStar[];
  /** Keys, brightest first. */
  brightest: string[];
  /** Keys, nearest first. */
  nearest: string[];
  unplaced: string[];
}

/**
 * The two lists as one: the nearest stars less the Sun, and the brightest, a bright star that
 * is a row of the nearby table (its `nearby_star`) taking that row's values and the bright
 * star's name, so it's one star in both lists.
 */
export function starsOf(brightRows: readonly BrightRow[], nearRows: readonly NearRow[]): Stars {
  const near = nearRows
    .filter((row) => row.distance_from_sun.value > 0)
    .slice(0, LIST_SIZE)
    .map((row, i) => nearStar(row, i + 1));
  const byKey = new Map(near.map((star) => [star.key, star]));
  const stars = [...near];
  const brightest: string[] = [];
  const unplaced: string[] = [];
  brightRows.slice(0, LIST_SIZE).forEach((row, i) => {
    const rank = i + 1;
    // Its row of the nearby table, else a nearest star of the same object, so a star whose
    // link to its row is missing still isn't drawn twice.
    const twin =
      (row.nearby_star && byKey.get(`${row.nearby_star.catalog}:${row.nearby_star.record}`)) ||
      (row.object && near.find((star) => star.objectId === row.object!.id));
    if (twin) {
      twin.brightRank = rank;
      twin.name = row.object?.canonical_name ?? twin.name;
      twin.hp = magOf(row.photometry.hp_mag);
      brightest.push(twin.key);
      return;
    }
    const star = brightStar(row, rank);
    if (!star) {
      unplaced.push(row.object?.canonical_name ?? `HIP ${row.hip}`);
      return;
    }
    stars.push(star);
    brightest.push(star.key);
  });
  return { stars, brightest, nearest: near.map((s) => s.key), unplaced };
}

/** The lists a star is in. */
export function groupsOf(star: MagStar): Group[] {
  return [
    ...(star.brightRank !== null ? (["brightest"] as const) : []),
    ...(star.nearRank !== null ? (["nearest"] as const) : []),
  ];
}

/**
 * How many times as bright one magnitude looks as another: 100 for 5 magnitudes, by the
 * package's magnitude unit. Over 1 when the first is the brighter (the smaller).
 */
export function timesBrighter(magnitude: number, than: number) {
  return q(magnitude - than, "mag").to("").value;
}
