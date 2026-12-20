// A Gaia field star picked on the map (field/pick.ts): its values as the octree holds them,
// its Gaia designation (the octree's release, DR3 or DR4) once its node's ids load, and its
// name and type where the API knows the designation (GET /objects/{identifier}).
import { distanceModulusPc } from "@arcosmos/astronomy";
import type { GaiaRelease } from "./field/octree";
import type { FieldStar } from "./field/pick";
import { kindOf } from "#/components/apps/pick/values";
import { minus, type KeyValue, type StarInfo } from "#/components/apps/pick/starInfo";
import type { CardNote } from "#/components/apps/viewport/card";
import { LY_PER_PC } from "#/components/apps/nearby/space";
import { starColor } from "#/components/apps/nearby/stars";
import type { ObjectBody } from "./types";

/** What the API says of the star's designation. */
export type FieldLookup =
  | { status: "pending" }
  | { status: "found"; body: ObjectBody }
  | { status: "none" }
  | { status: "error"; message: string };

/** A field star picked: the star, its source_id once known, and its lookup. */
export interface FieldSelection {
  kind: "field";
  key: string;
  star: FieldStar;
  /** The release its source_id is from: the octree's. */
  release: GaiaRelease;
  sourceId: bigint | null;
  /** Why its id didn't load, if it didn't. */
  idError: string | null;
  lookup: FieldLookup | null;
}

/** Its designation, as its release names it. */
export function designationOf(release: GaiaRelease, sourceId: bigint) {
  return `${release} ${sourceId}`;
}

/** Its name: the API's where it knows the star, else its designation, else a placeholder. */
export function fieldTitle(s: FieldSelection) {
  if (s.lookup?.status === "found") return s.lookup.body.data.canonical_name;
  return s.sourceId !== null ? designationOf(s.release, s.sourceId) : `A ${s.release} star`;
}

/** Three significant figures, as the octree's distances merit. */
function figures(value: number) {
  return Number(value.toPrecision(3)).toLocaleString("en-US");
}

/** Its values, from its record. Distances and magnitudes are derived, so they're rounded. */
function valuesOf(star: FieldStar) {
  const { position, absG, bpRp } = star.record;
  const pc = Math.hypot(...position);
  const hasG = !Number.isNaN(absG);
  return {
    pc,
    distance: `${figures(pc)} pc`,
    distanceLy: figures(pc * LY_PER_PC),
    // G again, from absolute G and the distance it was derived with.
    g: hasG ? (absG + distanceModulusPc(pc)).toFixed(2) : null,
    absG: hasG ? absG.toFixed(2) : null,
    bpRp: bpRp === null ? null : bpRp.toFixed(3),
  };
}

/** Where each value comes from, as the octree's release placed the star. */
function sourcesOf(s: FieldSelection) {
  const { release } = s;
  const { modelDistance } = s.star.record;
  const dr4 = release === "Gaia DR4";
  return {
    distance: modelDistance
      ? "Gaia DR4: GSP-Phot's distance, a model estimate from the star's BP/RP spectrum, parallax and photometry, with a prior. Its parallax isn't precise enough to place it."
      : dr4
        ? "Gaia DR4: 1000 / (parallax − ESA's zero-point), as the map's octree places it. Its corrected parallax is at least 5 times its error (10 unless noted)."
        : "Gaia DR3: 1000 / parallax, as the map's octree places it. Its parallax is at least 5 times its error (10 unless noted).",
    g: `${release}'s G, from the octree's absolute G and distance, to the hundredth of a magnitude.`,
    absG: dr4
      ? "Derived from Gaia DR4: G + 5 − 5 log₁₀(distance / pc), at the distance above, no extinction correction. Rounded."
      : "Derived from Gaia DR3: G + 5 log₁₀(parallax / mas) − 10, no extinction correction. Rounded.",
    color: `${release}'s BP − RP, to the millimagnitude the octree keeps.`,
  };
}

/** How naming it is going: its id from the octree, then what the API knows of it. */
function statusOf(s: FieldSelection): StarInfo["status"] {
  if (s.idError) {
    return { tone: "error", text: `Its ${s.release} id didn't load: ${s.idError}` };
  }
  if (s.sourceId === null) return { tone: "busy", text: `Loading its ${s.release} id…` };
  if (s.lookup?.status === "pending") {
    return { tone: "busy", text: "Asking the API what it knows of it…" };
  }
  if (s.lookup?.status === "error") {
    return { tone: "error", text: `The API lookup failed: ${s.lookup.message}` };
  }
  if (s.lookup?.status === "none") {
    return { tone: "plain", text: "The API knows no object by this designation." };
  }
  return null;
}

/**
 * What may be off about a field star's values, from its record's flags, after how it was
 * placed: by its parallax, or by a model distance.
 */
function notesOf(s: FieldSelection): CardNote[] {
  const record = s.star.record;
  const dr4 = s.release === "Gaia DR4";
  const notes: CardNote[] = [];
  if (record.modelDistance) {
    notes.push({
      tone: "warn",
      title: "Placed by a model distance",
      text: "GSP-Phot's, not a measured parallax: an estimate from its spectrum, parallax and photometry that leans on a prior and on stellar models.",
    });
  } else {
    notes.push({
      tone: "info",
      title: "Placed by its own parallax",
      text: dr4
        ? "At 1000 / (parallax − ESA's zero-point)."
        : "At 1000 / parallax, with no zero-point correction.",
    });
  }
  if (record.distanceUncertain) {
    notes.push({
      tone: "warn",
      title: "Uncertain distance",
      text: record.modelDistance
        ? "GSP-Phot's 16th to 84th percentiles reach more than 10% either side of its distance."
        : "Its parallax is under 10 times its error, so its distance is uncertain by 10 to 20%.",
    });
  }
  if (record.ruwe) {
    notes.push({
      tone: "warn",
      title: "Poor astrometric fit",
      text: "Its RUWE is over 1.4, often from an unresolved companion, so its parallax may be off.",
    });
  }
  if (record.unreliableAstrometry) {
    notes.push({
      tone: "warn",
      title: "Unreliable astrometry",
      text: "ESA flags its position, parallax and proper motion as unreliable.",
    });
  }
  if (record.unreliableG) {
    notes.push({
      tone: "warn",
      title: "Unreliable brightness",
      text: "ESA flags its G-band photometry as unreliable, so its brightness may be off.",
    });
  }
  return notes;
}

/** A picked Gaia field star: its values from its record, and its name once the API gives it. */
export function fieldStarInfo(s: FieldSelection): StarInfo {
  const { star, release, sourceId, lookup } = s;
  const { record } = star;
  const object = lookup?.status === "found" ? lookup.body.data : null;
  const title = fieldTitle(s);
  const designation = sourceId === null ? null : designationOf(release, sourceId);
  const v = valuesOf(star);
  const source = sourcesOf(s);
  const [x, y, z] = record.position;
  const keyValues: KeyValue[] = [
    { label: "Apparent G", value: v.g, source: source.g },
    { label: "Absolute G", value: v.absG, source: source.absG },
    { label: "BP − RP", value: v.bpRp, source: source.color, swatch: true },
  ].flatMap((k) => (k.value === null ? [] : [{ ...k, value: minus(k.value) }]));
  return {
    key: s.key,
    title,
    kind: object ? kindOf(object.object_type) : `${release} star`,
    // A star known only to Gaia is titled by it.
    designation: object && designation !== title ? designation : null,
    listed: designation,
    distance: {
      value: record.modelDistance ? `About ${v.distanceLy}` : v.distanceLy,
      error: null,
      source: source.distance,
    },
    status: statusOf(s),
    color: starColor(record.bpRp),
    objectId: object?.id ?? null,
    measurable: false,
    planets: 0,
    keyValues,
    values: [
      {
        label: record.modelDistance ? "Distance (model)" : "Distance",
        value: v.distance,
        source: source.distance,
      },
      { label: "Apparent G", value: v.g ?? "—", source: source.g },
      { label: "Absolute G", value: v.absG ?? "—", source: source.absG },
      { label: "BP − RP", value: v.bpRp ?? "—", source: source.color },
      {
        label: `${release} id`,
        value: sourceId?.toString() ?? "Loading…",
        source: `Its source_id in ${release}, read from the octree's ids for its node.`,
      },
      {
        label: "Galactic x, y, z",
        value: `${figures(x)}, ${figures(y)}, ${figures(z)} pc`,
        source:
          "Parsecs from the Sun, as the octree places it: x toward the galactic center, y along the Sun's orbit, z toward the north galactic pole.",
      },
    ],
    notes: notesOf(s),
  };
}
