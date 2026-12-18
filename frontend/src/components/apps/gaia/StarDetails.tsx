// What the card says of a picked star the API gave the map: one of its own (the nearby-stars
// catalogs'), one of the sky's brightest (Hipparcos's), or one searched for that it doesn't
// draw as its own. The Gaia field's stars are in FieldStarDetails.tsx.
import type { CatalogInfo } from "api/rpc";
import { objectTypeLabel, roundToUncertainty } from "#/components/apps/format";
import { derivedDistanceNote, distanceSource } from "#/components/apps/lookup/summary";
import { SourceLabel } from "#/components/apps/parts";
import type { Luminary } from "./bright";
import { designation, parallaxIsPoor, starColor, starName, UNKNOWN_COLOR } from "./stars";
import {
  derived,
  distanceFromSun,
  percent,
  positionValues,
  published,
  type FullValue,
  type StarInfo,
  type StarNote,
} from "./starInfo";
import type { BrightStar, DistanceBody, NearbyCenter, NearbyStar } from "./types";
import { QuantityValue, type Quantity } from "./values";

/** A star measured to: one of the map's own, or the Sun. */
export interface MeasureTarget {
  /** Its key on the map. */
  key: string;
  name: string;
  /** Its Arcosmos object, which the API names it by; null for a row with none. */
  objectId: string | null;
}

/** A distance being measured from the picked star to another, by GET /objects/{a}/distance/{b}. */
export type Measurement =
  | { to: MeasureTarget; status: "pending" }
  | { to: MeasureTarget; status: "done"; body: DistanceBody }
  | { to: MeasureTarget; status: "error"; message: string };

/** An object's type in words, as a title's start: "Star", "Brown dwarf". */
export function kindOf(type: string | null) {
  const label = objectTypeLabel(type);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Its parallax's error as a share of it, or null without one. */
function parallaxShare(p: Quantity | null | undefined) {
  if (!p?.uncertainty || p.value <= 0) return null;
  return p.uncertainty.value / p.value;
}

/**
 * A value the API estimates or derives, rounded to its uncertainty, since its further digits
 * mean nothing; the value as computed shows on hover.
 */
export function DerivedValue({ q }: { q: Quantity | null | undefined }) {
  const rounded = q?.uncertainty ? roundToUncertainty(q.value, q.uncertainty.value) : null;
  if (!q || !rounded) return <QuantityValue q={q} />;
  const unit = q.unit === "mag" ? "" : ` ${q.unit}`;
  return (
    <span
      className="flex min-w-0 flex-col font-mono tabular-nums"
      title={`As computed: ${q.value} ± ${q.uncertainty?.value}${unit}`}
    >
      <span>
        {rounded.value}
        {unit}
      </span>
      <span className="text-muted-foreground">± {rounded.error}</span>
    </span>
  );
}

/** The catalog and release a star's row is from, among all values. */
function catalogValue(source: NearbyStar["source"], catalogs: CatalogInfo[]): FullValue {
  return { label: "Catalog", value: <SourceLabel source={source} catalogs={catalogs} /> };
}

/** A picked star of the map's own (the nearby-stars catalogs'). */
export function ownStarInfo(key: string, star: NearbyStar, catalogs: CatalogInfo[]): StarInfo {
  const { photometry: ph, object } = star;
  const from = catalogs.find((c) => c.id === star.source.catalog)?.name ?? star.source.catalog;
  // No Gaia G, but CNS5's from Hipparcos: shown in Gaia's place, and named as such.
  const fromHip = ph.g_mag === null && ph.g_mag_from_hip !== null;
  const share = parallaxShare(star.parallax);
  const title = starName(star);
  const other = object ? designation(star.designations) : null;

  const distance = `Derived by the API from ${from}'s parallax: 1000 / parallax.`;
  const absolute =
    "Derived by the API: G + 5 log₁₀(parallax / mas) − 10, with no extinction correction.";
  const g = fromHip ? `${from}'s estimate from Hipparcos photometry.` : `${from}'s, as published.`;
  const color = fromHip
    ? "CNS5's color from Hipparcos V and I. Not BP − RP: it spans about a third of BP − RP's range."
    : "Gaia's, as its catalog publishes it. The map colors the star by it.";
  const absoluteG = fromHip ? ph.absolute_g_mag_from_hip : ph.absolute_g_mag;

  const notes: StarNote[] = [];
  if (parallaxIsPoor(star)) {
    notes.push({
      tone: "warn",
      title: "Uncertain distance",
      text:
        share === null
          ? "Its parallax isn't positive, so 1000 / parallax, which places it, means nothing."
          : `Its parallax's error is ${percent(share)} of it, so 1000 / parallax, which places it, is biased.`,
    });
  }
  if (fromHip) {
    notes.push({
      tone: "warn",
      title: "Too bright for Gaia",
      text: "Its G and color are CNS5's estimates from Hipparcos photometry, not Gaia measurements, and the map draws it by them. Its color is G − RP, not BP − RP.",
    });
  } else if (ph.g_mag === null) {
    notes.push({
      tone: "warn",
      title: "The map can't draw it",
      text: "It has no G magnitude, from Gaia or Hipparcos, so only its ring shows.",
    });
  }
  if (!object) {
    notes.push({
      tone: "info",
      title: "A catalog row alone",
      text: "No Arcosmos object is linked to this row yet, so it has no page or portrait and can't be measured to.",
    });
  }

  return {
    key,
    title,
    kind: object ? kindOf(object.object_type) : "Star",
    designation: other !== title ? other : null,
    listed: null,
    distance: distanceFromSun(star.distance_from_sun, distance),
    status: null,
    color: starColor(ph.bp_rp?.value ?? null, ph.g_rp_from_hip?.value ?? null),
    objectId: object?.id ?? null,
    measurable: object !== null,
    planets: star.planet_count,
    besideSun: false,
    keyValues: [
      ...published(
        fromHip ? "G (Hipparcos)" : "Apparent G",
        fromHip ? ph.g_mag_from_hip : ph.g_mag,
        g,
      ),
      ...derived("Absolute G", absoluteG, absolute),
      ...published(
        fromHip ? "G − RP (Hip.)" : "BP − RP",
        fromHip ? ph.g_rp_from_hip : ph.bp_rp,
        color,
      ).map((v) => ({ ...v, swatch: true })),
    ],
    values: [
      { label: "Distance", value: <DerivedValue q={star.distance_from_sun} />, source: distance },
      {
        label: "Parallax",
        value: <QuantityValue q={star.parallax} />,
        source: "As its catalog publishes it.",
      },
      {
        label: fromHip ? "G (Hipparcos)" : "Apparent G",
        value: <QuantityValue q={fromHip ? ph.g_mag_from_hip : ph.g_mag} />,
        source: g,
      },
      { label: "Absolute G", value: <DerivedValue q={absoluteG} />, source: absolute },
      {
        label: fromHip ? "G − RP (Hip.)" : "BP − RP",
        value: <QuantityValue q={fromHip ? ph.g_rp_from_hip : ph.bp_rp} />,
        source: color,
      },
      ...positionValues(
        star.position,
        "As its catalog publishes it, with no proper motion applied.",
      ),
      {
        label: "Planets",
        value: star.planet_count,
        source: "The NASA Exoplanet Archive's planets for this star.",
      },
      catalogValue(star.source, catalogs),
    ],
    notes,
  };
}

/** Where an estimated G or BP − RP comes from, wherever one is shown. */
const ESTIMATE_SOURCE =
  "Estimated by the API from Hipparcos's Hp magnitude and colors, by Gaia EDR3's published relations between the two catalogs (Riello et al. 2021, A&A 649, A3). Not a Gaia measurement.";

/**
 * Where a bright star's distance comes from, in words. It's the one the star's own page gives:
 * the literature compilation's where it has one, else SIMBAD's parallax, else the most precise.
 */
function brightDistanceSource(star: BrightStar, catalogs: CatalogInfo[]) {
  const note = derivedDistanceNote(star.distance_from_sun, catalogs);
  if (!note) return "No catalog gives it a distance, nor a parallax at least 5 times its error.";
  return star.object ? `${note} Its own page gives the same.` : note;
}

/** Whether a bright star is placed by something other than Hipparcos's own parallax. */
function placedOtherwise(star: BrightStar) {
  const input = star.distance_from_sun?.inputs[0];
  return (
    input !== undefined &&
    !(input.quantity === "parallax" && input.unit === "mas" && input.value === star.parallax.value)
  );
}

/**
 * One of the sky's brightest stars (bright.ts), drawn from Hipparcos: why it isn't Gaia's, its
 * Hipparcos values as published, and the estimates the map draws it by.
 */
export function brightStarInfo(luminary: Luminary, catalogs: CatalogInfo[]): StarInfo {
  const { star } = luminary;
  const { object, photometry: ph } = star;
  const estimate = ph.gaia_estimate;
  const distance = star.distance_from_sun;
  const share = distance?.uncertainty ? distance.uncertainty.value / distance.value : null;

  const distanceNote = brightDistanceSource(star, catalogs);
  const absolute =
    "Derived by the API: the estimated G less the distance modulus at its distance from the Sun, with no extinction correction. The map draws the star by it.";
  const color = `${ESTIMATE_SOURCE} From V − I; its uncertainty is the relation's scatter. The map colors the star by it.`;

  const notes: StarNote[] = [
    {
      tone: "warn",
      title: "Drawn from Hipparcos, not Gaia",
      text: "Stars this bright saturate Gaia's detectors, so its G and color are estimates from Hipparcos photometry. Gaia's own copy of it is hidden.",
    },
  ];
  if (share !== null && share > 0.1) {
    notes.push({
      tone: "warn",
      title: "Uncertain distance",
      text: `Its distance is uncertain by ${percent(share)}, so it could lie that much nearer or farther.`,
    });
  }
  if (distance && placedOtherwise(star)) {
    notes.push({
      tone: "info",
      title: "Not placed by Hipparcos's parallax",
      text: `Placed by ${distanceSource(distance.inputs[0], catalogs)}, the distance its own page gives.`,
    });
  }
  notes.push({
    tone: "info",
    title: "Not corrected for dust",
    text: "Dust dims and reddens the farther of the brightest stars.",
  });

  return {
    key: luminary.key,
    title: luminary.label,
    kind: object ? kindOf(object.object_type) : "Star",
    designation: object ? `HIP ${star.hip}` : null,
    listed: null,
    distance: distanceFromSun(distance, distanceNote),
    status: null,
    color: starColor(estimate?.bp_rp?.value ?? null),
    objectId: object?.id ?? null,
    measurable: false,
    planets: 0,
    besideSun: object !== null,
    keyValues: [
      ...derived("G (est.)", estimate?.g_mag, ESTIMATE_SOURCE),
      ...derived("Abs. G (est.)", estimate?.absolute_g_mag, absolute),
      ...derived("BP − RP (est.)", estimate?.bp_rp, color).map((v) => ({ ...v, swatch: true })),
    ],
    values: [
      { label: "Distance", value: <DerivedValue q={distance} />, source: distanceNote },
      {
        label: "Hipparcos parallax",
        value: <QuantityValue q={star.parallax} />,
        source: "Hipparcos's (the 2007 new reduction), as published.",
      },
      {
        label: "Hp",
        value: <QuantityValue q={ph.hp_mag} />,
        source: "Hipparcos's own magnitude, as published.",
      },
      {
        label: "B − V",
        value: <QuantityValue q={ph.b_v} />,
        source: "Hipparcos's, as published.",
      },
      {
        label: "V − I",
        value: <QuantityValue q={ph.v_i} />,
        source: "Hipparcos's, as published.",
      },
      {
        label: "G, estimated",
        value: <DerivedValue q={estimate?.g_mag} />,
        source: ESTIMATE_SOURCE,
      },
      {
        label: "Absolute G, estimated",
        value: <DerivedValue q={estimate?.absolute_g_mag} />,
        source: absolute,
      },
      {
        label: "BP − RP, estimated",
        value: <DerivedValue q={estimate?.bp_rp} />,
        source: color,
      },
      ...positionValues(star.position, "Hipparcos's, at its epoch, with no proper motion applied."),
      catalogValue(star.source, catalogs),
    ],
    notes,
  };
}

/** A star searched for that the map doesn't draw as its own (yet: its row may be loading). */
export function foundStarInfo(
  key: string,
  center: NearbyCenter,
  catalogs: CatalogInfo[],
): StarInfo {
  const from = catalogs.find((c) => c.id === center.source.catalog)?.name ?? center.source.catalog;
  const distance = `Derived by the API from ${from}'s parallax: 1000 / parallax.`;
  return {
    key,
    title: center.object.canonical_name,
    kind: kindOf(center.object.object_type),
    designation: null,
    listed: null,
    distance: distanceFromSun(center.distance_from_sun, distance),
    status: null,
    color: UNKNOWN_COLOR,
    objectId: center.object.id,
    measurable: false,
    planets: 0,
    besideSun: false,
    keyValues: [],
    values: [
      { label: "Distance", value: <DerivedValue q={center.distance_from_sun} />, source: distance },
      ...positionValues(center.position, "As its catalog publishes it."),
      catalogValue(center.source, catalogs),
    ],
    notes: [],
  };
}
