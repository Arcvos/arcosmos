// The object lookup's key facts: the few values the panel leads with. Each is one
// catalog's value as published (a derived radius rounded to its uncertainty), and names
// its catalog on hover. The Measurements tab lists every value from every catalog.
import type { CatalogInfo, DerivedValue, Measurement } from "api/rpc";
import {
  catalogShortName,
  formatMeasurement,
  formatUncertainty,
  isPreferredModelValue,
  quantityInfo,
  roundToSignificant,
  roundToUncertainty,
} from "#/components/apps/format";
import { CompactUncertainty } from "#/components/apps/parts";
import { isSun, SUN } from "#/components/apps/portrait/portrait";
import {
  modelPipeline,
  radiusEvidence,
  SOLAR_RADIUS_KM,
  usableModelRadii,
  type StarKind,
} from "#/components/apps/sizes/radius";
import type { Fact } from "#/components/apps/viewport/overlay";
import type { ObjectData } from "./types";

/** At most this many facts: one row across the panel. */
const MAX_FACTS = 4;

/**
 * Where several catalogs publish a quantity, the one shown: SIMBAD first, as the reference
 * compilation (derived radii take its parallax too), and GCNS last, whose distances are in
 * kpc. Catalogs not listed follow, in the API's order.
 */
const CATALOG_ORDER = ["simbad", "nasa-exoplanet-archive", "cns5", "jmdc", "gcns"];

/**
 * The quantities a fact can show, in the order tried; a slot takes the first one present.
 * Gaia DR4's model estimates (`_estimated`) come last in theirs: a measurement, or a value
 * derived from one, always wins. A white dwarf shows none of them (factFor).
 */
const FOR_PLANETS: string[][] = [
  ["radius"],
  ["mass", "minimum_mass"],
  ["orbital_period"],
  ["equilibrium_temperature"],
  ["semi_major_axis"],
  ["discovery_year"],
];

const FOR_OTHERS: string[][] = [
  ["spectral_type"],
  ["morphological_type"],
  ["effective_temperature", "effective_temperature_estimated"],
  ["radius", "radius_estimated"],
  ["distance", "parallax"],
  ["mass", "mass_estimated"],
  ["angular_size_major_axis"],
  ["radial_velocity"],
  ["redshift"],
  ["magnitude_gaia_g", "magnitude_2mass_j"],
];

/** Labels short enough for a narrow column. Others are the Measurements tab's. */
const SHORT_LABELS: Record<string, string> = {
  effective_temperature: "Temperature",
  equilibrium_temperature: "Equilibrium temp.",
  morphological_type: "Morphology",
  orbital_period: "Period",
  angular_size_major_axis: "Angular size",
  discovery_year: "Discovered",
  effective_temperature_estimated: "Temp. (model)",
  radius_estimated: "Radius (model)",
  mass_estimated: "Mass (model)",
};

function labelOf(quantity: string) {
  return SHORT_LABELS[quantity] ?? quantityInfo(quantity).label;
}

function rank(m: Measurement) {
  const i = CATALOG_ORDER.indexOf(m.source.catalog);
  return i === -1 ? CATALOG_ORDER.length : i;
}

/**
 * The value of a quantity the panel shows where several catalogs publish one: the first
 * catalog in CATALOG_ORDER, and within it the API's order, ESA's preferred model value first.
 */
export function preferredMeasurement(
  object: Pick<ObjectData, "measurements">,
  quantity: string,
): Measurement | undefined {
  return object.measurements
    .filter((m) => m.quantity === quantity)
    .sort(
      (a, b) =>
        rank(a) - rank(b) || Number(isPreferredModelValue(b)) - Number(isPreferredModelValue(a)),
    )[0];
}

/**
 * The key facts for an object: up to four, from the quantities its catalogs publish. None of
 * a white dwarf's is a Gaia DR4 model estimate.
 */
export function keyFacts(
  object: ObjectData,
  catalogs: CatalogInfo[],
  { whiteDwarf }: Pick<StarKind, "whiteDwarf">,
): Fact[] {
  const kind = { sun: isSun(object), whiteDwarf };
  const slots = object.object_type === "planet" ? FOR_PLANETS : FOR_OTHERS;
  const facts: Fact[] = [];
  for (const quantities of slots) {
    if (facts.length === MAX_FACTS) break;
    const fact = quantities.reduce<Fact | null>(
      (found, q) => found ?? factFor(object, q, catalogs, kind),
      null,
    );
    if (fact) facts.push(fact);
  }
  return facts;
}

function factFor(
  object: ObjectData,
  quantity: string,
  catalogs: CatalogInfo[],
  kind: StarKind,
): Fact | null {
  // Gaia DR4's models have no white dwarfs among them: they put Sirius B, measured at
  // 25,922 K, at 3,495 K, and its radius at twelve times the measured one or more. The masses follow.
  if (kind.whiteDwarf && quantity.endsWith("_estimated")) return null;
  const label = labelOf(quantity);
  // Only a derived radius stands in a fact's slot: the distance slot shows what a catalog
  // published (a parallax), and the summary above gives the distance derived from it.
  const derived =
    quantity === "radius" ? object.derived.find((d) => d.quantity === quantity) : undefined;
  const published =
    quantity === "radius_estimated"
      ? usableModelRadii(object.measurements, kind)[0]
      : preferredMeasurement(object, quantity);
  // A published value beats one derived from an estimate or inferred, as in the radius block.
  const indirect = derived !== undefined && radiusEvidence(derived) !== "measured";
  if (derived && !(indirect && published)) return derivedFact(label, derived);
  if (published) return publishedFact(label, published, catalogs);
  return kind.sun ? sunFact(quantity, label) : null;
}

function publishedFact(label: string, m: Measurement, catalogs: CatalogInfo[]): Fact {
  const u = m.uncertainty;
  // A plain error fits under the value; percentiles and ellipses wait for the tooltip.
  const short = u?.kind === "symmetric" || u?.kind === "asymmetric";
  const full = formatUncertainty(u);
  const release = m.source.release ? ` ${m.source.release}` : "";
  const model = m.quantity.endsWith("_estimated");
  return {
    label,
    value: formatMeasurement(m),
    extra: short ? <CompactUncertainty u={u} /> : undefined,
    source: (
      <>
        {model && `A model estimate (${modelPipeline(m)}), not a measurement. `}
        {catalogShortName(m.source.catalog, catalogs)}
        {release}
        {!short && full && <> · {full}</>}
      </>
    ),
  };
}

/** A value the API computed, rounded to its uncertainty, with the value as computed on hover. */
function derivedFact(label: string, d: DerivedValue): Fact {
  const full = `${formatMeasurement(d)} ${formatUncertainty(d.uncertainty) ?? ""}`.trim();
  const rounded = d.uncertainty ? roundToUncertainty(d.value, d.uncertainty.value) : null;
  const evidence = radiusEvidence(d);
  const value = rounded
    ? formatMeasurement({ value: rounded.value, unit: d.unit })
    : d.uncertainty === null
      ? `≈ ${formatMeasurement({ value: roundToSignificant(d.value), unit: d.unit })}`
      : full;
  return {
    label,
    value,
    extra: rounded ? `± ${rounded.error}` : undefined,
    source: (
      <>
        {evidence === "estimated" && "An estimate. "}
        {evidence === "inferred" && "Inferred, not measured. "}Computed by Arcosmos from its{" "}
        {d.method.replaceAll("_", " ")}, not published by a catalog. As computed:{" "}
        <span className="font-mono">{full}</span>
      </>
    ),
  };
}

/**
 * The Sun's reference values, for the quantities no catalog the API reads publishes: the
 * ones its portrait is drawn from, and the IAU's nominal radius.
 */
function sunFact(quantity: string, label: string): Fact | null {
  switch (quantity) {
    case "spectral_type":
      return { label, value: SUN.spectralType.value, source: SUN.spectralType.source };
    case "effective_temperature":
      return { label, value: `${SUN.temperature.value} K`, source: SUN.temperature.source };
    case "radius":
      return {
        label,
        value: `${SOLAR_RADIUS_KM.toLocaleString("en-US")} km`,
        source: "The nominal solar radius, IAU 2015 Resolution B3",
      };
    default:
      return null;
  }
}
