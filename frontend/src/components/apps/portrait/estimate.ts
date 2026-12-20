// What kind of star an untyped star probably is, from its place on the H-R diagram: its Gaia
// color and absolute magnitude, less the dust Gaia DR4's GSP-Phot estimates. Most of Gaia's
// stars have no published type, so a page would say only "a star". It is an estimate made
// here, not a catalog's, and whatever shows one says so (EstimateBadge.tsx). Where a star's
// place could mean more than one kind, there is none.
//
// The Gaia app's card and the star's own page both draw it through portraitWithEstimate, from
// the object's own values, so the two always agree.
import { distanceModulusPc } from "@arcosmos/astronomy";
import { colorTemperature } from "#/components/apps/nearby/stars";
import type { Classification, ObjectData } from "#/components/apps/lookup/types";
import { portraitOf, withArticle, type AssumedType, type Portrait } from "./portrait";
import type { SizeClass } from "./spectral";

/** Where a star lies on the H-R diagram, as observed, and how far it is, in parsecs. */
export interface Place {
  absG: number;
  bpRp: number;
  pc: number;
}

/**
 * Within this distance dust hardly counts, so a star's color and brightness are taken as they
 * are: the portraits' limit too (UNREDDENED_PC in portrait.ts).
 */
export const DUST_FREE_PC = 70;

/** The dust toward a star, mag: what it dims G by, and reddens BP - RP by. */
export interface Dust {
  ag: number;
  ebpminrp: number;
}

/**
 * The main sequence: the median absolute G of the nearby-stars table's stars by BP - RP, those
 * within 100 pc whose parallax is at least 50 times its error, less its white dwarfs and
 * giants (measured 2026-12-18, at least 101 stars a bin). Nine in ten lie from about 1.2 mag
 * above it, where pairs seen as one star are, to 0.7 below.
 */
const MAIN_SEQUENCE: [bpRp: number, absG: number][] = [
  [-0.1, 0.76],
  [0.1, 1.4],
  [0.3, 2.09],
  [0.5, 2.93],
  [0.7, 3.95],
  [0.9, 5.04],
  [1.1, 5.92],
  [1.3, 6.55],
  [1.5, 7.1],
  [1.7, 7.63],
  [1.9, 8.19],
  [2.1, 8.77],
  [2.3, 9.41],
  [2.5, 10.04],
  [2.7, 10.65],
  [2.9, 11.28],
  [3.1, 11.89],
  [3.3, 12.44],
  [3.5, 12.92],
  [3.7, 13.36],
  [3.9, 13.71],
  [4.1, 14.02],
  [4.3, 14.33],
  [4.5, 14.58],
];

/** The main sequence's absolute G at a color, interpolated; its ends' beyond them. */
function mainSequence(bpRp: number) {
  const last = MAIN_SEQUENCE.length - 1;
  if (bpRp <= MAIN_SEQUENCE[0][0]) return MAIN_SEQUENCE[0][1];
  for (let i = 1; i <= last; i++) {
    const [c1, m1] = MAIN_SEQUENCE[i];
    if (bpRp > c1) continue;
    const [c0, m0] = MAIN_SEQUENCE[i - 1];
    return m0 + ((m1 - m0) * (bpRp - c0)) / (c1 - c0);
  }
  return MAIN_SEQUENCE[last][1];
}

/**
 * The BP - RP, corrected for dust, from which a dwarf is a red one (M), not an orange one (K).
 * GSP-Phot takes too much dust off cool dwarfs, so M0 V, at 1.84 as measured, comes out near
 * this: of SIMBAD's dwarfs past 125 pc, nine in ten M ones lie above 1.62, and nine in ten K
 * ones below 1.26.
 */
const RED_DWARF_CORRECTED = 1.6;

/**
 * The kind of star at an absolute G and BP - RP, as a title would name it ("red dwarf"), or
 * null where it isn't clear. `dust` is what to correct them by; past DUST_FREE_PC a star
 * without it gets none, since a reddened star passes for a cooler one.
 */
export function likelyKind(star: Place, dust: Dust | null): string | null {
  // Dust moves a star toward the red and down, along the main sequence's upper side, so none
  // lands among the white dwarfs. GSP-Phot doesn't model them, so its dust isn't used. All but
  // a few in a hundred of the nearby-stars table's lie above the fainter line; far under it,
  // the color is off.
  const faintest = 13.6 + 2 * star.bpRp;
  if (star.bpRp < 1.5 && star.absG > 10 + 2.6 * star.bpRp && star.absG < faintest) {
    return "white dwarf";
  }

  const near = star.pc <= DUST_FREE_PC;
  if (!near && dust === null) return null;
  const bpRp = near || !dust ? star.bpRp : star.bpRp - dust.ebpminrp;
  const absG = near || !dust ? star.absG : star.absG - dust.ag;
  // Supergiants, and what the brightest giants can't be told from.
  if (absG < -3.5) return null;
  const below = absG - mainSequence(bpRp);
  // Well under the main sequence: a hot subdwarf, or values that are off.
  if (below > 1) return null;

  const kelvin = colorTemperature(bpRp);
  // Hotter than the Sun's class, a dwarf and a giant lie too close to tell apart.
  if (kelvin >= 10000) return "hot blue star";
  if (kelvin >= 7300) return "A-type star";
  if (kelvin >= 6000) return "F-type star";
  if (below < -1.2) return bpRp >= 0.95 && absG < 2.8 ? "red giant" : null;
  if (kelvin >= 5300) return "yellow dwarf";
  if (near ? kelvin >= 3900 : bpRp < RED_DWARF_CORRECTED) return "orange dwarf";
  // Fainter than this it may be a brown dwarf.
  return absG < 15 ? "red dwarf" : null;
}

/**
 * SIMBAD's types whose stars don't follow the rules above, so an estimate would mislead: stars
 * still forming (redder and brighter than they'll settle at), pairs outshone by the gas they
 * trade, Cepheids and other evolved stars passing between kinds, the most massive stars, and
 * brown dwarfs. A candidate for one counts too.
 */
const ELSEWHERE = new Set(["Y*O", "CV*", "XB*", "Ce*", "WV*", "RV*", "pA*", "RC*", "Ma*", "BD*"]);

/** What a star is taken to be, how that was found in words, and how its portrait is drawn. */
export interface Estimate extends AssumedType {
  /** "Likely a red giant". */
  title: string;
  source: string;
}

/** The size each kind is drawn at. The hotter kinds don't settle one. */
const SIZES: Record<string, SizeClass> = {
  "red giant": "giant",
  "yellow dwarf": "dwarf",
  "orange dwarf": "dwarf",
  "red dwarf": "dwarf",
  "white dwarf": "white_dwarf",
};

type Measured = Pick<ObjectData, "measurements" | "derived">;

/** One catalog's value of a quantity for an object, where it's a number. */
function valueOf(
  { measurements }: Pick<ObjectData, "measurements">,
  catalog: string,
  quantity: string,
) {
  const m = measurements.find((x) => x.quantity === quantity && x.source.catalog === catalog);
  return m && typeof m.value === "number" && !m.limit ? { ...m, value: m.value } : null;
}

/** The catalogs a star's G, BP and RP are read from, all three from the first that has them. */
const PHOTOMETRY = [
  { catalog: "gaia-dr4", name: "Gaia DR4" },
  { catalog: "gaia-dr3", name: "Gaia DR3" },
  { catalog: "cns5", name: "CNS5" },
];

/**
 * How far BP and RP together may be from what a star of their color has for its G, as a share
 * of G's flux. BP and RP are read through a wide window, so beside a bright star they take in
 * its light: HD 127170 B's add up to twelve times its G, and by their color, its neighbor's, it
 * would pass for a white dwarf. A fifth can shift BP - RP by about 0.3 mag.
 */
const EXCESS_MAX = 0.2;

/**
 * The corrected BP and RP flux excess, C*, from a star's magnitudes: Riello et al. 2021 (A&A
 * 649, A3), Eq. 6 and Table 2, at Gaia EDR3's zero points. DR4's stars center on it too.
 */
function fluxExcess(g: number, bp: number, rp: number) {
  const flux = (mag: number, zeroPoint: number) => 10 ** (-0.4 * (mag - zeroPoint));
  const x = bp - rp;
  const usual =
    x < 0.5
      ? 1.15436 + 0.033772 * x + 0.032277 * x ** 2
      : x < 4
        ? 1.162004 + 0.011464 * x + 0.049255 * x ** 2 - 0.005879 * x ** 3
        : 1.057572 + 0.140537 * x;
  return (flux(bp, 25.3385) + flux(rp, 24.7479)) / flux(g, 25.6874) - usual;
}

/**
 * Where an object's own values place it on the H-R diagram, and whose they are. Its distance is
 * by the rules the Gaia viewer's octree places a star by (gaia/field/place.ts): its parallax
 * less ESA's zero-point, where that is at least 5 times its error and ESA doesn't call the
 * astrometry unreliable, else GSP-Phot's model distance. Last, the distance the API derives:
 * DR4 gives a star it fits an orbit to no parallax (40 Eri B). Null where its G is called
 * unreliable, or its color isn't its own.
 */
export function placeOf(object: Measured): (Place & { from: string }) | null {
  for (const { catalog, name } of PHOTOMETRY) {
    const value = (quantity: string) => valueOf(object, catalog, quantity);
    const g = value("magnitude_gaia_g");
    const bp = value("magnitude_gaia_bp");
    const rp = value("magnitude_gaia_rp");
    if (!g || !bp || !rp) continue;
    if (g.note?.includes("unreliable_g_photometry")) return null;
    if (Math.abs(fluxExcess(g.value, bp.value, rp.value)) > EXCESS_MAX) return null;

    const parallax = value("parallax");
    const error = parallax?.uncertainty?.kind === "symmetric" ? parallax.uncertainty.value : null;
    const corrected = parallax && parallax.value - (value("parallax_zero_point")?.value ?? 0);
    const measured =
      corrected !== null &&
      error !== null &&
      corrected >= 5 * error &&
      !parallax?.note?.includes("unreliable_astrometry");
    const derived = object.derived.find((x) => x.quantity === "distance" && x.unit === "pc");
    const pc = measured
      ? 1000 / corrected
      : (value("distance_estimated")?.value ?? derived?.value ?? 0);
    if (!(pc > 0)) return null;
    return { absG: g.value - distanceModulusPc(pc), bpRp: bp.value - rp.value, pc, from: name };
  }
  return null;
}

/** GSP-Phot's dust toward a star, among its object's Gaia DR4 values. */
function dustOf(object: Pick<ObjectData, "measurements">): Dust | null {
  const ag = valueOf(object, "gaia-dr4", "extinction_gaia_g_estimated");
  const ebpminrp = valueOf(object, "gaia-dr4", "reddening_gaia_bp_rp_estimated");
  return ag && ebpminrp ? { ag: ag.value, ebpminrp: ebpminrp.value } : null;
}

/**
 * The estimate for an object, only where nothing published says more than that it's a star:
 * `published` is its portrait by what is published alone.
 */
export function estimateOf(
  object: Measured,
  classifications: Classification[],
  published: Portrait | null,
): Estimate | null {
  if (published?.kind !== "stars" || published.typed) return null;
  const types = classifications.flatMap((c) => c.definition?.path ?? [c.otype]);
  if (types.some((t) => ELSEWHERE.has(t))) return null;
  const place = placeOf(object);
  if (!place) return null;
  const dust = dustOf(object);
  const kind = likelyKind(place, dust);
  if (kind === null) return null;
  // GSP-Phot's dust counted, so its model temperature does too. It has no white dwarfs among
  // its models, and calls the hottest of them 4,000 K; near the Sun it can put two magnitudes
  // of dust before a star (61 Cyg A). Those are drawn by their color.
  const modeled = dust !== null && place.pc > DUST_FREE_PC && kind !== "white dwarf";
  const from = `Arcosmos's estimate, from its absolute G (${mag(place.absG)}) and BP − RP (${mag(place.bpRp)}) in ${place.from}`;
  return {
    kind,
    title: `Likely ${withArticle(kind)}`,
    size: SIZES[kind] ?? null,
    color: modeled ? null : { bpRp: place.bpRp, kelvin: colorTemperature(place.bpRp) },
    source: modeled
      ? `${from}, less the dust GSP-Phot estimates in front of it (${mag(dust.ag)} and ${mag(dust.ebpminrp)} mag). Neither SIMBAD nor the NASA Exoplanet Archive lists a spectral type for it.`
      : `${from}. Neither SIMBAD nor the NASA Exoplanet Archive lists a spectral type for it.`,
  };
}

const mag = (value: number) => value.toFixed(2).replace("-", "−");

/**
 * An object's portrait, and what kind of star it was drawn as where no type is published. The
 * portrait is null for a kind of object they don't cover.
 */
export function portraitWithEstimate(
  object: Pick<ObjectData, "object_type" | "measurements" | "derived" | "sources">,
  classifications: Classification[],
  catalogName: (id: string) => string,
): { portrait: Portrait | null; estimate: Estimate | null } {
  const published = portraitOf(object, classifications, catalogName);
  const estimate = estimateOf(object, classifications, published);
  return {
    portrait: estimate ? portraitOf(object, classifications, catalogName, estimate) : published,
    estimate,
  };
}
