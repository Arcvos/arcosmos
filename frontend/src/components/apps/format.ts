// Display helpers for the object lookup app. Published values are printed exactly as the API
// returns them, never rounded: a reader comparing two catalogs' parallaxes needs every digit
// each one published. Units are only typeset. The one conversion is sexagesimal coordinates,
// shown beside the decimal degrees they come from. A value the API computes is rounded to
// its uncertainty (roundToUncertainty), since its further digits mean nothing; the page
// shows the full value on hover.
import {
  distanceFromParallax,
  formatAngle,
  fromMeasurement,
  q,
  roundToSignificant,
  roundToUncertainty,
} from "@arcosmos/astronomy";
import type { CatalogInfo, Measurement, Uncertainty } from "api/rpc";

/** A published value, in full. */
export function formatValue(value: number | string) {
  return String(value);
}

/** Units as the API writes them, typeset. Units not listed print as written. */
const UNITS: Record<string, string> = {
  deg: "°",
  arcmin: "′",
  d: "days",
  yr: "years",
  R_earth: "R⊕",
  M_earth: "M⊕",
  R_sun: "R☉",
  M_sun: "M☉",
  L_sun: "L☉",
  S_earth: "S⊕",
  "log10(L_sun)": "log₁₀ L☉",
  "log10(cm/s^2)": "log₁₀ cm s⁻²",
};

/**
 * A value the NASA Exoplanet Archive calculated itself rather than took from a paper: a
 * mass from the radius, a radius from the mass, a temperature from the star. Its reference
 * is "Calculated Value", linking to the archive's page on how (pscp_calc.html).
 */
export function isCalculated(m: Pick<Measurement, "reference">) {
  return m.reference?.label === "Calculated Value" || !!m.reference?.url?.includes("pscp_calc");
}

/**
 * Whether a Gaia DR4 model value is the one ESA prefers for the source, among the pipelines
 * that give the quantity (GSP-Phot's or another module's), as the API's note says.
 */
export function isPreferredModelValue(m: Pick<Measurement, "note">) {
  return m.note?.includes("ESA's preferred value") ?? false;
}

/**
 * Gaia DR4's model temperature for a source: ESA's preferred value, else the first a
 * pipeline gives. Null when DR4 gives none.
 */
export function modelTemperature(measurements: Measurement[]) {
  const temperatures = measurements.filter(
    (m): m is Measurement & { value: number } =>
      m.quantity === "effective_temperature_estimated" &&
      m.unit === "K" &&
      typeof m.value === "number" &&
      m.value > 0,
  );
  return temperatures.find(isPreferredModelValue) ?? temperatures[0] ?? null;
}

/** Units written against the number, with no space: 66′, 90°. */
const ATTACHED = new Set(["deg", "arcmin"]);

export function formatUnit(unit: string | null) {
  if (unit === null) return null;
  return { text: UNITS[unit] ?? unit, attached: ATTACHED.has(unit) };
}

/** A measurement's value with its limit sign and unit: "< 0.0063", "768.0665 mas". */
export function formatMeasurement(m: Pick<Measurement, "value" | "unit" | "limit">) {
  const sign = m.limit === "upper" ? "< " : m.limit === "lower" ? "> " : "";
  const unit = formatUnit(m.unit);
  const value = `${sign}${formatValue(m.value)}`;
  if (!unit) return value;
  return unit.attached ? `${value}${unit.text}` : `${value} ${unit.text}`;
}

// How a computed value is rounded is @arcosmos/astronomy's rule, so every client of the API
// rounds the same way: the error to two significant digits, the value to the same place.
export { roundToSignificant, roundToUncertainty } from "@arcosmos/astronomy";

/**
 * A published value's one-sigma error, read as the API reads one for the values it derives:
 * a symmetric error, or the larger side of an asymmetric one or of percentiles
 * (@arcosmos/astronomy's symmetrized("larger")). Null when none is known, when a side is
 * missing, or when zero, which a catalog writes for none. An error ellipse gives none.
 */
export function oneSigma(
  m: Pick<Measurement, "value" | "unit" | "uncertainty" | "limit">,
): number | null {
  if (typeof m.value !== "number" || m.uncertainty?.kind === "error_ellipse") return null;
  const sigma = fromMeasurement(m).symmetrized("larger").sigma;
  return sigma !== null && sigma > 0 ? sigma : null;
}

/** An uncertainty in the form its catalog publishes it, or null when none is given. */
export function formatUncertainty(u: Uncertainty | null) {
  if (u === null) return null;
  switch (u.kind) {
    case "symmetric":
      return `± ${u.value}`;
    case "asymmetric":
      // Published as an upper error (>= 0) and a lower error (<= 0).
      if (u.plus !== null && u.minus !== null && u.plus === -u.minus) return `± ${u.plus}`;
      return `+${u.plus ?? "?"} / ${u.minus ?? "?"}`;
    case "error_ellipse": {
      const angle = u.angle_deg === null ? "" : `, PA ${u.angle_deg}°`;
      return `ellipse ${u.major ?? "?"} × ${u.minor ?? "?"} ${u.unit}${angle}`;
    }
    case "percentiles":
      return `${u.p16 ?? "?"} to ${u.p84 ?? "?"} (16th–84th percentile)`;
  }
}

/**
 * A published value with its error as published, for a sentence or a table cell:
 * "6.55 ± 0.83", "12.43 +0.02 / -0.01". Other kinds of error are left to the value's own page.
 */
export function formatPublished(m: Pick<Measurement, "value" | "uncertainty">) {
  const value = formatValue(m.value);
  const u = m.uncertainty;
  return u?.kind === "symmetric" || u?.kind === "asymmetric"
    ? `${value} ${formatUncertainty(u)}`
    : value;
}

/** A number written as text, its thousands grouped as prose prints them: "1,170.5". */
export function groupThousands(text: string) {
  const [whole, fraction] = text.split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? withCommas : `${withCommas}.${fraction}`;
}

/**
 * A distance in light-years, from a distance or a parallax measurement: rounded to its
 * uncertainty, "498 ± 63", or to three significant digits after "≈" without one. The
 * error is the larger side of an asymmetric one, and a parallax is turned into a distance
 * to first order (@arcosmos/astronomy's distanceFromParallax).
 */
export function lightYearsText(
  m: Pick<Measurement, "value" | "unit" | "uncertainty"> & Partial<Pick<Measurement, "limit">>,
) {
  const quantity = fromMeasurement(m).symmetrized("larger");
  const ly = (m.unit === "mas" ? distanceFromParallax(quantity.as("angle")) : quantity).to("ly");
  const rounded = ly.sigma ? roundToUncertainty(ly.value, ly.sigma) : null;
  return rounded
    ? `${groupThousands(rounded.value)} ± ${groupThousands(rounded.error)}`
    : `≈ ${groupThousands(roundToSignificant(ly.value))}`;
}

// --- Quantities -----------------------------------------------------------------------

export const QUANTITY_GROUPS = [
  "Astrometry",
  "Physical properties",
  "Model estimates",
  "Orbit",
  "Photometry",
  "Apparent size",
  "Classification",
  "Discovery",
  "Other",
] as const;

export type QuantityGroup = (typeof QUANTITY_GROUPS)[number];

/** What a group's values are, where a reader must know it before reading them. */
export const GROUP_NOTES: Partial<Record<QuantityGroup, string>> = {
  "Model estimates":
    "Gaia DR4's model estimates: values its pipelines (GSP-Phot, FLAME, ESP-UCD and others) " +
    "fit with stellar models and priors to the star's spectrum, parallax and photometry. They " +
    "aren't measurements, and can differ from a measurement of the same quantity. Most are " +
    "a median with its 16th and 84th percentiles, which can sit unevenly about it. ESA's " +
    "preferred values from other modules, and ESP-ELS's class, come with no uncertainty.",
};

interface QuantityInfo {
  label: string;
  group: QuantityGroup;
  /** What the quantity means, where its name doesn't say. */
  hint?: string;
}

/** SIMBAD's magnitudes, magnitude_<band>, U to K, with the light each band measures. */
const SIMBAD_MAGNITUDES: Record<string, QuantityInfo> = Object.fromEntries(
  (
    [
      ["u", "ultraviolet light"],
      ["b", "blue light"],
      ["v", "yellow-green light"],
      ["r", "red light"],
      ["i", "near-infrared light (about 0.8 µm)"],
      ["j", "infrared light (about 1.2 µm)"],
      ["h", "infrared light (about 1.6 µm)"],
      ["k", "infrared light (about 2.2 µm)"],
    ] as const
  ).map(([band, light]) => [
    `magnitude_${band}`,
    {
      label: `${band.toUpperCase()} magnitude`,
      group: "Photometry" as const,
      hint: `The object's brightness in ${light}, as SIMBAD compiles it from the paper its reference names, so the band's exact system is that paper's. Vega or AB, where SIMBAD says which, is its basis.`,
    },
  ]),
);

/** Every quantity the API names, in the order the app lists them within their group. */
const QUANTITIES: Record<string, QuantityInfo> = {
  parallax: { label: "Parallax", group: "Astrometry" },
  distance: { label: "Distance", group: "Astrometry" },
  proper_motion_ra: {
    label: "Proper motion in RA",
    group: "Astrometry",
    hint: "μα* = μα cos δ, as every catalog here publishes it.",
  },
  proper_motion_dec: { label: "Proper motion in Dec", group: "Astrometry" },
  radial_velocity: { label: "Radial velocity", group: "Astrometry" },
  redshift: { label: "Redshift", group: "Astrometry" },
  parallax_zero_point: {
    label: "Parallax zero-point",
    group: "Astrometry",
    hint: "Gaia DR4's tentative zero-point for this source's parallax (tentative_parallax_bias). Subtract it from Gaia DR4's parallax before computing a distance: uncorrected, its parallaxes are biased by a few hundredths of a mas, which makes distant stars' distances several percent too long.",
  },
  ruwe: {
    label: "RUWE",
    group: "Astrometry",
    hint: "Gaia's renormalised unit weight error. Near 1 for a good single-star fit; above about 1.4 suggests a binary or a poor fit.",
  },
  effective_temperature: { label: "Effective temperature", group: "Physical properties" },
  radius: { label: "Radius", group: "Physical properties" },
  equatorial_radius: {
    label: "Equatorial radius",
    group: "Physical properties",
    hint: "From the centre to the equator. A spinning planet bulges there: Saturn's is a tenth longer than its polar radius.",
  },
  polar_radius: {
    label: "Polar radius",
    group: "Physical properties",
    hint: "From the centre to a pole.",
  },
  mass: { label: "Mass", group: "Physical properties" },
  minimum_mass: {
    label: "Minimum mass",
    group: "Physical properties",
    hint: "M sin i: the mass a radial-velocity orbit implies, for an orbit seen edge-on.",
  },
  metallicity: { label: "Metallicity", group: "Physical properties" },
  luminosity: { label: "Luminosity", group: "Physical properties" },
  log_luminosity: { label: "Luminosity", group: "Physical properties" },
  log_surface_gravity: { label: "Surface gravity", group: "Physical properties" },
  age: { label: "Age", group: "Physical properties" },
  distance_estimated: {
    label: "Distance (model)",
    group: "Model estimates",
    hint: "GSP-Phot's distance, fitted together with the star's temperature, gravity, metallicity and extinction. Where the parallax is precise, the distance from the parallax (less its zero-point) is the more direct; GSP-Phot's also places stars whose parallax alone can't.",
  },
  effective_temperature_estimated: {
    label: "Temperature (model)",
    group: "Model estimates",
    hint: "The effective temperature of the model that best fits the star's spectrum and brightness, one for each of Gaia's pipelines. A white dwarf's is wrong: the models have none among them, and make most of them stars of a few thousand degrees, however hot they are.",
  },
  log_surface_gravity_estimated: { label: "Surface gravity (model)", group: "Model estimates" },
  metallicity_estimated: {
    label: "Metallicity (model)",
    group: "Model estimates",
    hint: "[M/H]: the star's abundance of elements heavier than helium, relative to the Sun's, on a log scale.",
  },
  radius_estimated: {
    label: "Radius (model)",
    group: "Model estimates",
    hint: "FLAME's radius comes from the star's luminosity and GSP-Phot's temperature; GSP-Phot's from its fit to the BP/RP spectrum. Arcosmos uses one only when no measured or estimated angular diameter gives a radius, FLAME's first, and never for a white dwarf: the models have none among them, and make most about ten times too large.",
  },
  luminosity_estimated: { label: "Luminosity (model)", group: "Model estimates" },
  mass_estimated: {
    label: "Mass (model)",
    group: "Model estimates",
    hint: "FLAME's, from stellar evolution models: the mass of a single star with this luminosity and temperature. None of the models is a white dwarf's.",
  },
  age_estimated: {
    label: "Age (model)",
    group: "Model estimates",
    hint: "FLAME's, from stellar evolution models. Ages are poorly constrained for most main-sequence stars, whose luminosity and temperature change slowly.",
  },
  evolutionary_stage_estimated: {
    label: "Evolutionary stage (model)",
    group: "Model estimates",
    hint: "FLAME's place for the star along its evolution tracks, as a number: lower on the main sequence, higher for subgiants and giants.",
  },
  extinction_gaia_g_estimated: {
    label: "Extinction in G (model)",
    group: "Model estimates",
    hint: "A_G: how much dust between us and the star dims it in Gaia's G band, in magnitudes.",
  },
  reddening_gaia_bp_rp_estimated: {
    label: "Reddening in BP − RP (model)",
    group: "Model estimates",
    hint: "E(BP − RP): how much that dust reddens the star's BP − RP color, in magnitudes.",
  },
  spectral_type_estimated: {
    label: "Emission-line class (model)",
    group: "Model estimates",
    hint: "ESP-ELS's class for an emission-line star (such as a Be star or a T Tauri star), from its RP spectrum. A class tag, with no uncertainty.",
  },
  orbital_period: { label: "Orbital period", group: "Orbit" },
  semi_major_axis: { label: "Semi-major axis", group: "Orbit" },
  eccentricity: { label: "Eccentricity", group: "Orbit" },
  inclination: { label: "Inclination", group: "Orbit" },
  insolation_flux: {
    label: "Insolation",
    group: "Orbit",
    hint: "Flux received, relative to Earth's.",
  },
  equilibrium_temperature: { label: "Equilibrium temperature", group: "Orbit" },
  angular_diameter_limb_darkened: {
    label: "Limb-darkened diameter",
    group: "Apparent size",
    hint: "The star's angular diameter, corrected for its darker edge: the diameter of the star itself.",
  },
  angular_diameter_uniform_disk: {
    label: "Uniform-disk diameter",
    group: "Apparent size",
    hint: "The diameter of an evenly bright disk fitted to the data. A few percent smaller than the limb-darkened diameter, depending on the wavelength.",
  },
  angular_diameter_limb_darkened_estimated: {
    label: "Estimated diameter",
    group: "Apparent size",
    hint: "An angular diameter estimated, not measured: JSDC's, from the star's brightness in several bands and its spectral type, through relations calibrated on measured diameters. Its error includes 2% for the method's biases.",
  },
  angular_diameter_estimate_chi2: {
    label: "Estimate χ²",
    group: "Apparent size",
    hint: "How far JSDC's estimates from different pairs of magnitudes disagree: below 2 for most stars. Above 5, JSDC flags the estimate, and Arcosmos derives no radius from it.",
  },
  angular_size_major_axis: { label: "Major axis", group: "Apparent size" },
  angular_size_minor_axis: { label: "Minor axis", group: "Apparent size" },
  angular_size_position_angle: {
    label: "Position angle",
    group: "Apparent size",
    hint: "Of the major axis, east of north.",
  },
  ...SIMBAD_MAGNITUDES,
  color_johnson_b_v: {
    label: "B − V",
    group: "Photometry",
    hint: "The star's magnitude in blue light less that in yellow-green: larger for a redder, cooler star.",
  },
  color_cousins_v_i: {
    label: "V − I",
    group: "Photometry",
    hint: "The star's magnitude in yellow-green light less that in the near infrared: larger for a redder star.",
  },
  photometric_variability: {
    label: "Variability",
    group: "Photometry",
    hint: "Gaia's photometric variability flag: whether its pipeline found the source's brightness to vary.",
  },
  spectral_type: { label: "Spectral type", group: "Classification" },
  morphological_type: { label: "Morphological type", group: "Classification" },
  classification: {
    label: "Type",
    group: "Classification",
    hint: "SIMBAD's main type, as its code (the Classifications tab defines it), or a Gaia DR4 candidate table the source is in: a quasar or galaxy candidate, not a confirmed one.",
  },
  class_probability_star: {
    label: "Star probability",
    group: "Classification",
    hint: "Gaia DR4's probability (DSC-Combmod) that the source is a star, from its BP/RP spectrum, photometry and astrometry. A probability, not a classification, published with no uncertainty.",
  },
  class_probability_quasar: {
    label: "Quasar probability",
    group: "Classification",
    hint: "Gaia DR4's probability (DSC-Combmod) that the source is a quasar. A probability, not a classification, published with no uncertainty. On its own it gives an impure sample: ESA's quasar candidate table is the cleaner list.",
  },
  class_probability_galaxy: {
    label: "Galaxy probability",
    group: "Classification",
    hint: "Gaia DR4's probability (DSC-Combmod) that the source is a galaxy. A probability, not a classification, published with no uncertainty. On its own it gives an impure sample: ESA's galaxy candidate table is the cleaner list.",
  },
  discovery_method: { label: "Method", group: "Discovery" },
  discovery_year: { label: "Year", group: "Discovery" },
  discovery_facility: { label: "Facility", group: "Discovery" },
};

const QUANTITY_ORDER = Object.keys(QUANTITIES);

const PHOTOMETRIC_SYSTEMS: Record<string, string> = {
  gaia: "Gaia",
  "2mass": "2MASS",
  hipparcos: "Hipparcos",
};

/** A quantity's label, group and hint. magnitude_<system>_<band> reads as "Gaia G". */
export function quantityInfo(quantity: string): QuantityInfo {
  const known = QUANTITIES[quantity];
  if (known) return known;
  const magnitude = /^magnitude_([a-z0-9]+)_([a-z0-9]+)$/.exec(quantity);
  if (magnitude) {
    const [, system, band] = magnitude;
    const bandLabel = band === "ks" ? "Ks" : band === "hp" ? "Hp" : band.toUpperCase();
    return {
      label: `${PHOTOMETRIC_SYSTEMS[system] ?? system.toUpperCase()} ${bandLabel}`,
      group: "Photometry",
    };
  }
  return { label: sentenceCase(quantity.replaceAll("_", " ")), group: "Other" };
}

/** Where a quantity sorts within its group: listed quantities in list order, then by name. */
export function quantityRank(quantity: string) {
  const index = QUANTITY_ORDER.indexOf(quantity);
  return index === -1 ? QUANTITY_ORDER.length : index;
}

// --- Catalogs, identifiers and matching -----------------------------------------------

/**
 * A catalog's short name: the abbreviation its full name ends with, as in "Fifth Catalogue
 * of Nearby Stars (CNS5)", else the name, else the id.
 */
export function catalogShortName(id: string, catalogs: CatalogInfo[]) {
  const name = catalogs.find((c) => c.id === id)?.name;
  if (!name) return id;
  return /\(([^()]+)\)\s*$/.exec(name)?.[1] ?? name;
}

/** A catalog as a sentence names it: "SIMBAD", "the NASA Exoplanet Archive". */
export function catalogInProse(id: string, catalogs: CatalogInfo[]) {
  const name = catalogShortName(id, catalogs);
  return /^(NASA|Arcosmos) /.test(name) ? `the ${name}` : name;
}

const NAMESPACES: Record<string, string> = {
  name: "Names",
  "name-iau": "IAU names",
  bayer_flamsteed: "Bayer / Flamsteed",
  variable_star: "Variable star",
  gaia_dr1: "Gaia DR1",
  gaia_dr2: "Gaia DR2",
  gaia_dr3: "Gaia DR3",
  gaia_dr4: "Gaia DR4",
  hip: "Hipparcos",
};

export function namespaceLabel(namespace: string) {
  return NAMESPACES[namespace] ?? namespace.toUpperCase();
}

const METHODS: Record<string, string> = {
  catalog_record: "Catalog record",
  simbad_identifier: "SIMBAD identifier",
  shared_gaia_dr2: "Shared Gaia DR2 source",
  shared_gaia_dr3: "Shared Gaia DR3 source",
  dr3_neighbourhood: "Gaia DR4's match to Gaia DR3",
};

/** How a record, identifier or relation was linked to the object. */
export function methodLabel(method: string) {
  return METHODS[method] ?? sentenceCase(method.replaceAll("_", " "));
}

/** How a query relates to the object's own names (Resolution and Candidate `match`). */
export function nameMatchLabel(match: "alias" | "name_variant" | "name" | "loose") {
  switch (match) {
    case "name":
      return "one of its names";
    case "name_variant":
      return "a spelling of one of its names";
    case "alias":
      return "one of its identifiers";
    case "loose":
      return "one of its names written without its spaces or punctuation";
  }
}

/** A confidence from 0 to 1, as a percentage. */
export function formatConfidence(confidence: number) {
  return `${Math.round(confidence * 1000) / 10}%`;
}

/** A canonical object type as words: "star_cluster" reads "star cluster". */
export function objectTypeLabel(type: string | null) {
  return type === null ? "Unclassified" : type.replaceAll("_", " ");
}

/** "brown dwarf" as a label of its own: "Brown dwarf". */
export function sentenceCase(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// --- Coordinates ----------------------------------------------------------------------

// Written by @arcosmos/astronomy's formatAngle, which rounds and carries as Astropy's
// Angle.to_string does, so a position reads here as it does in Astropy.

/**
 * Right ascension in degrees as hours, minutes and seconds, to 0.01 s: "14h 29m 34.16s".
 * One that rounds up to 24h is written 00h, as a right ascension runs from 0h up to 24h
 * (Astropy would write 24h 00m 00.00s).
 */
export function formatRa(deg: number) {
  const text = formatAngle(q(((deg % 360) + 360) % 360, "deg"), {
    unit: "hourangle",
    sep: ["h ", "m ", "s"],
    precision: 2,
    pad: true,
  });
  return text.startsWith("24h") ? `00h${text.slice(3)}` : text;
}

/** Declination in degrees as degrees, arcminutes and arcseconds, to 0.1″: "-62° 40′ 33.9″". */
export function formatDec(deg: number) {
  return formatAngle(q(deg, "deg"), {
    unit: "deg",
    sep: ["° ", "′ ", "″"],
    precision: 1,
    pad: true,
    alwaysSign: true,
  });
}
