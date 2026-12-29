// What an object's portrait shows, read from its published data: its spectral type, its
// SIMBAD types and, for a single star, a published temperature or, within 70 pc, its
// measured B-V. A star is colored as a model spectrum of its temperature and size (starColor
// in spectral.ts). A carbon star is colored instead by its Gaia BP - RP, an S star or one of
// M7 and later by its measured B-V and V-I, or either by its class's colors. The portrait is an illustration;
// `basis` lists what it was drawn from, so the page can say so.
import { NOMINAL_SOLAR_TEMPERATURE, parallaxDistancePc } from "@arcosmos/astronomy";
import { modelTemperature, oneSigma } from "#/components/apps/format";
import type { Classification, ObjectData } from "#/components/apps/lookup/types";
import {
  CLASS_COLORS,
  carbonColor,
  colorTemperature,
  deeperShade,
  isCarbon,
  laneColor,
  molecularClass,
  parseSpectralType,
  photometricColor,
  starColor,
  typicalTemperature,
  type SizeClass,
  type SpectralComponent,
} from "./spectral";

/** One star to draw. */
export interface StarSpec {
  /** Kelvin, for its color and how much convection shows on its surface. */
  temperature: number;
  size: SizeClass;
  flares: boolean;
  spots: boolean;
  /** A strong stellar wind, as a Wolf-Rayet star or luminous blue variable blows. */
  outflow: boolean;
  /** Linear sRGB, brightest channel 1. */
  color: [number, number, number];
  /** The dark lanes between convection cells, likewise. */
  lanes: [number, number, number];
}

/** A value a portrait was drawn from, and the catalog (or, for the Sun, reference) giving it. */
export interface Basis {
  label: string;
  value: string;
  catalog: string;
}

/**
 * What a star is taken to be where nothing published says: an estimate made here
 * (estimate.ts). The portrait's title and basis say it's one.
 */
export interface AssumedType {
  /** As a title names it: "red giant". */
  kind: string;
  /** Null where the kind doesn't settle it. */
  size: SizeClass | null;
  /**
   * Its Gaia color and the temperature of that, drawn in place of Gaia DR4's model temperature.
   * Null where the model's can be trusted.
   */
  color: { bpRp: number; kelvin: number } | null;
}

export type Portrait =
  | {
      kind: "stars";
      stars: StarSpec[];
      title: string;
      basis: Basis[];
      /** Whether its spectral type or SIMBAD types say more than that it's a star. */
      typed: boolean;
    }
  | { kind: "neutron_star"; pulsar: boolean; title: string; basis: Basis[] }
  | { kind: "black_hole"; candidate: boolean; title: string; basis: Basis[] };

/** Whether a portrait is of a white dwarf: published, suspected or estimated to be one. */
export function isWhiteDwarf(portrait: Portrait | null) {
  return portrait?.kind === "stars" && portrait.stars[0]?.size === "white_dwarf";
}

/** SIMBAD types that settle a star's size when its spectral type doesn't, in order. */
const SIZE_BY_TYPE: [string, SizeClass][] = [
  ["WD*", "white_dwarf"],
  ["BD*", "brown_dwarf"],
  ["WR*", "wolf_rayet"],
  ["sg*", "supergiant"],
  ["RG*", "giant"],
  ["AB*", "giant"],
  ["HB*", "giant"],
  ["C*", "giant"],
  ["S*", "giant"],
  ["MS*", "dwarf"],
  ["LM*", "dwarf"],
];

/** A representative temperature for a type when there's no spectral type: s*r is a red supergiant. */
const TEMPERATURE_BY_TYPE: [string, number][] = [
  ["WD*", 12000],
  ["BD*", 1500],
  ["WR*", 70000],
  ["s*r", 3600],
  ["s*y", 6000],
  ["s*b", 15000],
  ["RG*", 4500],
  ["C*", 3000],
  ["LM*", 3300],
];

const STELLAR = new Set(["star", "brown_dwarf", "multiple_star"]);

/**
 * Starspots are drawn and named only on a star cooler than this, in K (about F7). They come of
 * deep convection, which hotter stars lack: SIMBAD's rotating (`Ro*`) and BY Draconis (`BY*`)
 * types also hold Achernar (B6), Procyon (F5) and Zeta Puppis (O4), whose light varies for
 * other reasons.
 */
const SPOTS_BELOW = 6300;

/** What a star is called when nothing published says what kind it is. */
const UNTYPED = new Set(["star", "multiple star"]);

/**
 * Within this distance (pc) dust reddens a star's colors by nothing to speak of: Aumer &
 * Binney 2009 (MNRAS 397, 1286), Sect. 4.1, after Vergely et al. 1998 and Lallement et al.
 * 2003; Holmberg et al. 2007 measure E(B-V) about 0.0065 from 40 to 70 pc.
 */
const UNREDDENED_PC = 70;

/**
 * The largest error a measured B-V may have to set a star's color: about 80 K for a K
 * giant, where the models' B-V changes 0.06 per 100 K.
 */
const MAX_BV_ERROR = 0.05;

/** Sizes whose spectra aren't the models' (spectral.ts): no B-V places them on them. */
const UNMODELED = new Set<SizeClass>(["white_dwarf", "brown_dwarf", "wolf_rayet"]);

/**
 * The Sun is CNS5's row 0, and no catalog the API reads publishes its spectral type or
 * temperature. Its portrait uses reference values instead, each cited in the caption.
 */
export const SUN = {
  spectralType: { value: "G2V", source: "NASA Sun Fact Sheet" },
  temperature: { value: NOMINAL_SOLAR_TEMPERATURE, source: "IAU 2015 Resolution B3" },
};

export function isSun(object: Pick<ObjectData, "sources">) {
  return object.sources.some((s) => s.catalog === "cns5" && s.record === "0");
}

/** Classes whose letter is read with a leading vowel sound: an M dwarf, an F giant. */
const AN_LETTERS = new Set(["A", "E", "F", "H", "I", "L", "M", "N", "O", "R", "S", "X"]);

/** The color supergiants of each class are known by. */
const HUE: Record<string, string> = {
  O: "blue",
  B: "blue",
  A: "blue-white",
  F: "yellow",
  G: "yellow",
  K: "red",
  M: "red",
};

/**
 * How one star reads in the title, in the names astronomers use: "red dwarf", "blue
 * supergiant", "A-type main-sequence star". With no luminosity class, only the class.
 */
function describe(c: SpectralComponent | null, size: SizeClass | null) {
  if (size === "white_dwarf") return "white dwarf";
  if (size === "wolf_rayet") return "Wolf-Rayet star";
  const letter = c?.letter;
  if (letter === "LBV") return "luminous blue variable";
  if (size === "brown_dwarf") {
    return letter && "LTY".includes(letter) ? `${letter}-type brown dwarf` : "brown dwarf";
  }
  if (letter === "C") return "carbon star";
  if (letter === "S") return "S-type star";
  if (!letter) return size ? size.replace("_", " ") : "star";
  switch (size) {
    case null:
      return `${letter}-type star`;
    case "dwarf":
      return letter === "M"
        ? "red dwarf"
        : letter === "K"
          ? "orange dwarf"
          : letter === "G"
            ? "yellow dwarf"
            : `${letter}-type main-sequence star`;
    case "giant":
      return letter === "K" || letter === "M" ? "red giant" : `${letter}-type giant`;
    case "supergiant":
    case "hypergiant":
      return HUE[letter] ? `${HUE[letter]} ${size}` : `${letter}-type ${size}`;
    case "subdwarf":
      return letter === "O" || letter === "B" ? "hot subdwarf" : `${letter}-type subdwarf`;
    default:
      return `${letter}-type ${size.replace("_", " ")}`;
  }
}

export function withArticle(text: string) {
  const an = /^[A-Z][- ]/.test(text) ? AN_LETTERS.has(text[0]) : /^[aeiou]/i.test(text);
  return `${an ? "an" : "a"} ${text}`;
}

/**
 * The portrait for an object, or null when there is none yet (planets, galaxies, clusters
 * and anything else not stellar). `catalogName` names a catalog id for the caption. `assumed`
 * is for a star the portrait without it calls only "a star" (`typed` false).
 */
export function portraitOf(
  object: Pick<ObjectData, "object_type" | "measurements" | "sources">,
  classifications: Classification[],
  catalogName: (id: string) => string,
  assumed: AssumedType | null = null,
): Portrait | null {
  const { object_type: objectType, measurements } = object;
  // The canonical type decides what can have a portrait. SIMBAD's own types can't: planets
  // sit under `*` in its hierarchy, and some galaxies (M31) carry a stray `*` too.
  if (objectType !== null && objectType !== "black_hole" && !STELLAR.has(objectType)) return null;

  // SIMBAD's types, each with the types above it, so `Psr` also counts as `N*`. What the
  // object is comes from its main type only: secondary types are often one paper's claim
  // (eta Car carries a `Psr` from a 2019 paper). Secondary types add detail, such as flares.
  // A candidate type counts under the type it's a candidate for, only when main, and only for
  // a black hole (`BH?`) and for a size no confirmed type settles: Stephenson 2-18, with no
  // spectral type, is a candidate red supergiant (`s?r`).
  const main = new Map<string, Classification>();
  const confirmed = new Map<string, Classification>();
  const mainCandidate = new Map<string, Classification>();
  let mainCandidateFor: Classification | null = null;
  for (const c of classifications) {
    const definition = c.definition;
    if (definition?.candidate) {
      if (c.main && definition.candidate_for === "BH") mainCandidateFor = c;
      if (c.main)
        for (const t of definition.path) if (!mainCandidate.has(t)) mainCandidate.set(t, c);
      continue;
    }
    for (const t of definition?.path ?? [c.otype]) {
      if (!confirmed.has(t)) confirmed.set(t, c);
      if (c.main && !main.has(t)) main.set(t, c);
    }
  }
  const typeBasis = (c: Classification): Basis => ({
    label: "SIMBAD type",
    value: c.definition ? `${c.otype}, ${c.definition.description.toLowerCase()}` : c.otype,
    catalog: catalogName(c.source.catalog),
  });

  const hole = main.get("BH") ?? mainCandidateFor;
  if (hole || objectType === "black_hole") {
    const candidate = !main.has("BH") && objectType !== "black_hole";
    return {
      kind: "black_hole",
      candidate,
      title: candidate ? "A black hole candidate" : "A black hole",
      basis: hole ? [typeBasis(hole)] : [],
    };
  }
  const neutron = main.get("N*");
  if (neutron) {
    const pulsar = main.get("Psr");
    return {
      kind: "neutron_star",
      pulsar: !!pulsar,
      title: pulsar ? "A pulsar" : "A neutron star",
      basis: [typeBasis(pulsar ?? neutron)],
    };
  }
  // An unclassified object gets a black hole or neutron star above, but not a star.
  if (objectType === null) return null;

  // SIMBAD's spectral type first: most stars have one, and it keeps its flags (the e in M5.5Ve).
  // The Sun's reference values stand in only for what no catalog publishes.
  const sun = isSun(object);
  const measuredType = measurements
    .filter((m) => m.quantity === "spectral_type" && typeof m.value === "string")
    .sort(
      (a, b) => Number(b.source.catalog === "simbad") - Number(a.source.catalog === "simbad"),
    )[0];
  const spectral = measuredType
    ? { value: String(measuredType.value), source: catalogName(measuredType.source.catalog) }
    : sun
      ? SUN.spectralType
      : null;
  const components = spectral ? parseSpectralType(spectral.value) : [];

  // Size and temperature fall back on the main type, then on a secondary type.
  const first = <T>(list: [string, T][]) =>
    list.find(([t]) => main.has(t)) ?? list.find(([t]) => confirmed.has(t));
  const confirmedSize = first(SIZE_BY_TYPE);
  const candidateSize = confirmedSize
    ? undefined
    : SIZE_BY_TYPE.find(([t]) => mainCandidate.has(t));
  const sizeType = confirmedSize ?? candidateSize;
  // A candidate white dwarf takes a white dwarf's temperature: Gaia DR4's model one, which would
  // color it otherwise, is never right for one.
  const temperatureType =
    first(TEMPERATURE_BY_TYPE) ??
    (candidateSize?.[1] === "white_dwarf"
      ? TEMPERATURE_BY_TYPE.find(([t]) => t === candidateSize[0])
      : undefined);
  const flaring = confirmed.get("Er*") ?? confirmed.get("Fl*");
  const spotType = confirmed.get("BY*") ?? confirmed.get("RS*") ?? confirmed.get("Ro*");
  // A published temperature sets a single star's color; a pair's belongs to neither star.
  const measuredTemperature = measurements.find(
    (m) => m.quantity === "effective_temperature" && typeof m.value === "number",
  );
  const published =
    components.length > 1
      ? null
      : measuredTemperature
        ? {
            value: Number(measuredTemperature.value),
            source: catalogName(measuredTemperature.source.catalog),
          }
        : sun
          ? SUN.temperature
          : null;

  // A single star's measured colors, for a star colored by its molecular bands. Hipparcos
  // publishes B-V and V-I together; a pair's belong to neither star.
  const hipparcos = (quantity: string) =>
    measurements.find(
      (m) =>
        m.quantity === quantity && m.source.catalog === "hipparcos" && typeof m.value === "number",
    );
  const bv = hipparcos("color_johnson_b_v");
  const vi = hipparcos("color_cousins_v_i");
  const measuredColors =
    components.length <= 1 && bv && vi ? { bv: Number(bv.value), vi: Number(vi.value) } : null;
  // A single carbon star's Gaia BP and RP, from one release, DR4's before DR3's.
  const gaiaColors =
    components.length <= 1
      ? ((["gaia-dr4", "gaia-dr3"] as const)
          .map((catalog) => {
            const band = (quantity: string) =>
              measurements.find(
                (m) =>
                  m.quantity === quantity &&
                  m.source.catalog === catalog &&
                  typeof m.value === "number",
              );
            const bp = band("magnitude_gaia_bp");
            const rp = band("magnitude_gaia_rp");
            return bp && rp ? { bp: Number(bp.value), rp: Number(rp.value), catalog } : null;
          })
          .find((colors) => colors !== null) ?? null)
      : null;
  // A nearby single star's measured B-V, which sets the temperature its color is drawn at
  // where none is published: near enough to be unreddened by Hipparcos's own parallax (at
  // 5 sigma or better), and known well enough.
  const parallax = hipparcos("parallax");
  const parallaxError = parallax ? oneSigma(parallax) : null;
  const bvError = bv ? oneSigma(bv) : null;
  const nearbyBv =
    !published &&
    components.length <= 1 &&
    bv &&
    bvError !== null &&
    bvError <= MAX_BV_ERROR &&
    parallax &&
    parallaxError !== null &&
    Number(parallax.value) >= 5 * parallaxError &&
    parallaxDistancePc(Number(parallax.value)) <= UNREDDENED_PC
      ? Number(bv.value)
      : null;
  let colorPlaced = false;
  // Last, Gaia DR4's model temperature, for a star nothing else gives one: a star known only
  // to Gaia, or one SIMBAD has no spectral type or telling type for.
  const model =
    !published && components.length === 0 && !temperatureType && !assumed?.color
      ? modelTemperature(measurements)
      : null;
  let colorBasis: Basis | null = null;

  const stars = (components.length > 0 ? components : [null]).map((c, i) => {
    const size =
      c?.size ??
      (i === 0 ? sizeType?.[1] : undefined) ??
      (objectType === "brown_dwarf" ? "brown_dwarf" : null) ??
      assumed?.size ??
      null;
    // A spectral type's temperature depends on the size too: a K giant is cooler than a K dwarf.
    const typical = c ? typicalTemperature(c, size) : (temperatureType?.[1] ?? null);
    // Molecular bands set the color of a carbon, S or late M star, not its temperature.
    const molecular = molecularClass(c);
    // Its measured B-V places it on its kind's models, before its type: Arcturus's
    // K1.5 III reads as 4,487 K, its B-V 1.239 as about 4,300 K, near its measured 4,286 K.
    const fromColor =
      i === 0 && nearbyBv !== null && !molecular && !(size && UNMODELED.has(size))
        ? colorTemperature(nearbyBv, size, typical)
        : null;
    if (fromColor !== null) colorPlaced = true;
    const temperature =
      i === 0 && published
        ? published.value
        : (fromColor ??
          typical ??
          assumed?.color?.kelvin ??
          (i === 0 && model ? model.value : null));
    const coolDwarf = (size ?? "dwarf") === "dwarf" && (c?.letter === "M" || c?.letter === "K");
    // A carbon star by its Gaia BP - RP, an S or late M star by its Hipparcos colors, else by
    // its class's colors.
    const gaia = molecular && isCarbon(molecular) && i === 0 ? gaiaColors : null;
    const hipparcosColors = molecular && !isCarbon(molecular) && i === 0 ? measuredColors : null;
    const molecularColor = !molecular
      ? null
      : gaia
        ? carbonColor(gaia.bp - gaia.rp)
        : hipparcosColors
          ? photometricColor(hipparcosColors.bv, hipparcosColors.vi)
          : CLASS_COLORS[molecular].color;
    if (molecular && !colorBasis) {
      colorBasis = gaia
        ? {
            label: "colors",
            value: `BP ${gaia.bp}, RP ${gaia.rp}`,
            catalog: catalogName(gaia.catalog),
          }
        : hipparcosColors
          ? {
              label: "colors",
              value: `B−V ${hipparcosColors.bv}, V−I ${hipparcosColors.vi}`,
              catalog: "Hipparcos",
            }
          : {
              label: "the colors of",
              value: CLASS_COLORS[molecular].label,
              catalog: CLASS_COLORS[molecular].source,
            };
    }
    const spec: StarSpec = {
      temperature: temperature ?? 5800,
      // A star with no luminosity class is drawn as a dwarf, as most stars are.
      size: size ?? "dwarf",
      flares: i === 0 && (!!flaring || (!!c?.emission && coolDwarf)),
      spots: i === 0 && !!spotType && (temperature === null || temperature < SPOTS_BELOW),
      outflow: c?.letter === "LBV" || size === "wolf_rayet",
      // With nothing to set its temperature, the star is drawn white.
      color: molecularColor ?? (temperature === null ? [1, 1, 1] : starColor(temperature, size)),
      lanes: molecularColor
        ? deeperShade(molecularColor)
        : temperature === null
          ? [1, 1, 1]
          : laneColor(temperature, size),
    };
    // A size only a candidate type gave is named as a candidate: "a supergiant candidate".
    const candidate = i === 0 && !c?.size && candidateSize !== undefined;
    const noun = describe(c, size);
    return {
      spec,
      word:
        assumed?.kind ??
        (noun === "star" && objectType === "multiple_star"
          ? "multiple star"
          : `${noun}${candidate ? " candidate" : ""}`),
    };
  });

  const basis: Basis[] = [];
  if (spectral && components.length > 0) {
    basis.push({ label: "spectral type", value: spectral.value, catalog: spectral.source });
  }
  if (published) {
    basis.push({
      label: "effective temperature",
      value: `${published.value} K`,
      catalog: published.source,
    });
  }
  if (colorPlaced) basis.push({ label: "color", value: `B−V ${nearbyBv}`, catalog: "Hipparcos" });
  if (model && !colorPlaced) {
    basis.push({
      label: "model temperature",
      value: `${model.value} K`,
      catalog: catalogName(model.source.catalog),
    });
  }
  if (assumed?.color && !published && !colorPlaced) {
    basis.push({
      label: "color",
      value: `BP−RP ${assumed.color.bpRp.toFixed(2).replace("-", "−")}`,
      catalog: "Gaia",
    });
  }
  if (assumed) {
    basis.push({ label: "type", value: assumed.kind, catalog: "Arcosmos's estimate" });
  }
  if (colorBasis) basis.push(colorBasis);
  const types = [
    components.length === 0 && temperatureType ? confirmed.get(temperatureType[0]) : undefined,
    components.length === 0 && sizeType
      ? (confirmed.get(sizeType[0]) ?? mainCandidate.get(sizeType[0]))
      : undefined,
    flaring,
    stars[0].spec.spots ? spotType : undefined,
  ];
  for (const c of types) {
    if (c && !basis.some((b) => b.value.startsWith(`${c.otype},`))) basis.push(typeBasis(c));
  }

  const [lead, second] = stars;
  const leadText = lead.spec.flares
    ? `${lead.word} with flares`
    : lead.spec.spots
      ? `${lead.word} with starspots`
      : lead.word;
  const title = second
    ? `A pair: ${withArticle(leadText)} and ${withArticle(second.word)}`
    : `${assumed ? "Likely " : ""}${withArticle(leadText)}`;
  const typed = !assumed && (second !== undefined || !UNTYPED.has(lead.word));
  return { kind: "stars", stars: stars.map((s) => s.spec), title: capitalize(title), basis, typed };
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
