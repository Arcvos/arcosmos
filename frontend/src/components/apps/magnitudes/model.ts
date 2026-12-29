// The magnitudes instrument's stars: the stars that look brightest in our sky and the stars
// nearest the Sun, made one list from the API's two answers (server/magnitudes.ts). A star in
// both lists (Sirius, say) is one star, drawn once.
//
// Every star is given in one band, Gaia's G, so magnitudes compare. Where Gaia measured a
// star, its G is Gaia's; the stars too bright for Gaia have a G estimated from Hipparcos's
// photometry instead, either CNS5's (the nearby-stars table's `g_mag_from_hip`) or the API's
// (`gaia_estimate`, Riello et al. 2021), and each says which. Hipparcos saturated on the two
// brightest, Sirius and Canopus, so the API estimates theirs from SIMBAD's V instead, and
// Sirius, a nearby star too, takes that estimate rather than CNS5's from its Hp, which is
// about 0.4 mag too faint. A star's distance and absolute G come from the same row as its G,
// so the three always agree.
//
// A star counts once as the eye sees it, in both lists: one too close to a brighter one for the
// eye to split counts with it (foldCompanions). So α Centauri is one star, Rigil Kentaurus (A),
// and the brightest are those of the textbooks' lists. Of the nearest, CNS5 gives some pairs one
// row (α Centauri, EZ Aquarii) and others two (Sirius, 61 Cygni): counted so, each is one.
//
// Brown dwarfs aren't stars, so they aren't among the nearest (isBrownDwarf). The 20 nearest are
// then the 19 nearest star systems, as RECONS lists them (recons.org/TOP100.posted.htm), with
// Proxima Centauri, 2.2° from α Centauri, counted apart.
import { q, skyCoord } from "@arcosmos/astronomy";
import { oneSigma } from "#/components/apps/format";
import { designation, starColor, type Rgb } from "#/components/apps/nearby/stars";
import type { viewMagnitudes } from "#/server/magnitudes";

/** How many stars each list holds: the brightest in the sky, and the nearest to the Sun. */
export const LIST_SIZE = 20;

/**
 * How many more of the brightest are asked for than LIST_SIZE, so the list still holds 20 once
 * companions are folded into their stars. Among the 26 brightest by Hp only Toliman is one.
 */
export const BRIGHT_SPARE = 6;

/**
 * How many more rows of the nearest are asked for than LIST_SIZE: the Sun's own, and enough for
 * the companions and brown dwarfs that don't count. The 20 nearest take 28 rows of CNS5.
 */
export const NEAR_SPARE = 16;

/**
 * Two stars closer together than this on the sky look like one: the eye splits about 1
 * arcminute. α Centauri A and B, 19″ apart in 1991, are one point of light; Mizar and Alcor, 12′
 * apart, are two.
 */
export const EYE_SPLIT_ARCMIN = 1;

type Answers = Awaited<ReturnType<typeof viewMagnitudes>>;
type Ok<T> = Exclude<T, { error: unknown }>;
export type BrightBody = Ok<Answers["brightest"]>;
export type NearBody = Ok<Answers["nearest"]>;
export type BrightRow = BrightBody["data"][number];
export type NearRow = NearBody["data"][number];

/** The two lists. */
export type Group = "brightest" | "nearest";

/**
 * Where a star's G comes from: Gaia's own measurement, CNS5's estimate from Hipparcos, the
 * API's estimate from Hipparcos (`gaia_estimate`), or the API's estimate from V, for a star
 * Hipparcos saturated on (`gaia_estimate` from `v`).
 */
export type GSource = "gaia" | "cns5" | "estimate" | "v";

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
  const fromV = estimate?.g_mag.from === "v";
  return {
    key: `hip:${row.hip}`,
    name: row.object?.canonical_name ?? `HIP ${row.hip}`,
    objectId: row.object?.id ?? null,
    brightRank: rank,
    nearRank: null,
    g: magOf(estimate?.g_mag ?? null),
    gSource: estimate ? (fromV ? "v" : "estimate") : null,
    absG: magOf(estimate?.absolute_g_mag ?? null),
    pc,
    ly,
    hp: magOf(row.photometry.hp_mag),
    color: starColor(estimate?.bp_rp?.value ?? null),
  };
}

/** A star counted with a brighter one, which the eye can't split from it. */
export interface Folded {
  name: string;
  /** The brighter star's name. */
  into: string;
  /** The list it would have been in. */
  group: Group;
  /**
   * How far apart they are on the sky, in arcseconds; null where their positions are for
   * different years, since both have moved in between.
   */
  arcsec: number | null;
}

/** The stars, and the names of any of the brightest the API places at no distance. */
export interface Stars {
  stars: MagStar[];
  /** Keys, brightest first. */
  brightest: string[];
  /** Keys, nearest first. */
  nearest: string[];
  unplaced: string[];
  /** The stars counted with a brighter one: the bright ones, then the near ones. */
  folded: Folded[];
  /** The brown dwarfs as near as the nearest stars, by name, which aren't counted. */
  brownDwarfs: string[];
}

const nameOf = (row: BrightRow | NearRow) =>
  row.object?.canonical_name ?? ("hip" in row ? `HIP ${row.hip}` : designation(row.designations));

/**
 * The rows of a list, brightest first, less those within EYE_SPLIT_ARCMIN of a brighter one, and
 * those, each with the star it counts with. Hipparcos measured α Centauri's two stars apart, and
 * CNS5 Sirius's, where the eye sees one.
 */
export function foldCompanions<Row extends BrightRow | NearRow>(
  rows: readonly Row[],
  group: Group,
): { kept: Row[]; folded: Folded[] } {
  const kept: { row: Row; at: ReturnType<typeof skyCoord> | null }[] = [];
  const folded: Folded[] = [];
  for (const row of rows) {
    const { position } = row;
    const at = position && skyCoord({ ra: q(position.ra, "deg"), dec: q(position.dec, "deg") });
    const near =
      at &&
      kept
        .map((k) => ({ k, arcsec: k.at ? k.at.separation(at).to("arcsec").value : Infinity }))
        .find(({ arcsec }) => arcsec < EYE_SPLIT_ARCMIN * 60);
    if (near) {
      const sameYear = near.k.row.position?.epoch === position?.epoch;
      folded.push({
        name: nameOf(row),
        into: nameOf(near.k.row),
        group,
        arcsec: sameYear ? near.arcsec : null,
      });
    } else kept.push({ row, at });
  }
  return { kept: kept.map((k) => k.row), folded };
}

/**
 * Luhman 16, by its number in CNS5's GJ column: a pair of brown dwarfs, L8 and T1 (OpenStax
 * Astronomy 2e, Table I1), which the API types only as a multiple star.
 */
const BROWN_DWARF_PAIR = "11551";

/** Whether a row of the nearby-stars table is a brown dwarf, too light to shine as a star does. */
export const isBrownDwarf = (row: NearRow) =>
  row.object?.object_type === "brown_dwarf" || row.designations.gj === BROWN_DWARF_PAIR;

/** A near row's G, Gaia's or CNS5's, and past every star's where it has none. */
const nearG = ({ photometry: p }: NearRow) => p.g_mag?.value ?? p.g_mag_from_hip?.value ?? Infinity;

/** The nearest stars' rows, nearest first, and what was left out of them on the way. */
function nearestOf(rows: readonly NearRow[]) {
  const around = rows.filter((row) => row.distance_from_sun.value > 0);
  const { kept, folded } = foldCompanions(
    around.filter((row) => !isBrownDwarf(row)).sort((a, b) => nearG(a) - nearG(b)),
    "nearest",
  );
  const counted = around.filter((row) => kept.includes(row)).slice(0, LIST_SIZE);
  const reach = counted.at(-1)?.distance_from_sun.value ?? 0;
  return {
    counted,
    folded,
    brownDwarfs: around
      .filter((row) => isBrownDwarf(row) && row.distance_from_sun.value <= reach)
      .map(nameOf),
  };
}

/**
 * The two lists as one: the nearest stars less the Sun (nearestOf), and the brightest, a bright star that
 * is a row of the nearby table (its `nearby_star`) taking that row's values and the bright
 * star's name, so it's one star in both lists. But a bright star whose G the API estimated
 * from its V (Sirius) gives the row its own G, absolute G and distance: the row's G is from a
 * saturated Hp.
 */
export function starsOf(brightRows: readonly BrightRow[], nearRows: readonly NearRow[]): Stars {
  const nearest = nearestOf(nearRows);
  const near = nearest.counted.map((row, i) => nearStar(row, i + 1));
  const byKey = new Map(near.map((star) => [star.key, star]));
  const stars = [...near];
  const brightest: string[] = [];
  const unplaced: string[] = [];
  const { kept, folded } = foldCompanions(brightRows, "brightest");
  const counted = kept.slice(0, LIST_SIZE);
  counted.forEach((row, i) => {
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
      const own = row.photometry.gaia_estimate?.g_mag.from === "v" && brightStar(row, rank);
      if (own)
        Object.assign(twin, {
          g: own.g,
          gSource: own.gSource,
          absG: own.absG,
          pc: own.pc,
          ly: own.ly,
        });
      brightest.push(twin.key);
      return;
    }
    const star = brightStar(row, rank);
    if (!star) {
      unplaced.push(nameOf(row));
      return;
    }
    stars.push(star);
    brightest.push(star.key);
  });
  // Only the companions of the stars counted, not of the spares past them.
  const companionsOf = (all: Folded[], rows: readonly (BrightRow | NearRow)[]) =>
    all.filter((f) => rows.some((row) => nameOf(row) === f.into));
  return {
    stars,
    brightest,
    nearest: near.map((s) => s.key),
    unplaced,
    folded: [...companionsOf(folded, counted), ...companionsOf(nearest.folded, nearest.counted)],
    brownDwarfs: nearest.brownDwarfs,
  };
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
