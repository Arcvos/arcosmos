// A Gaia field star picked on the map (field/pick.ts): its values as the octree holds them,
// its Gaia designation (the octree's release, DR3 or DR4) once its node's ids load, and its
// name and type where the API knows the designation (GET /objects/{identifier}).
import { distanceModulusPc } from "@arcosmos/astronomy";
import { Facts, OverlayCard, type Fact } from "#/components/apps/viewport/overlay";
import type { GaiaRelease } from "./field/octree";
import type { FieldStar } from "./field/pick";
import { CloseUpButton } from "./CloseUp";
import { CardActions, Cautions, LookupLink, type Caution } from "./StarDetails";
import { LY_PER_PC } from "./stars";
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
    distanceLy: `${figures(pc * LY_PER_PC)} ly`,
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

/** The panel's key values for a picked field star (ViewportPanel's facts). */
export function fieldFacts(s: FieldSelection): Fact[] {
  const v = valuesOf(s.star);
  const source = sourcesOf(s);
  return [
    {
      label: s.star.record.modelDistance ? "From the Sun (model)" : "From the Sun",
      value: v.distance,
      extra: v.distanceLy,
      source: source.distance,
    },
    { label: "Gaia G", value: v.g ?? "—", source: source.g },
    { label: "Absolute G", value: v.absG ?? "—", source: source.absG },
    { label: "BP − RP", value: v.bpRp ?? "—", source: source.color },
  ];
}

/** A line under the panel's title: its designation under a name, or how the lookup went. */
export function fieldNote(s: FieldSelection): React.ReactNode {
  if (s.idError) return `Its ${s.release} id didn't load: ${s.idError}`;
  if (s.sourceId === null) return `Loading its ${s.release} id…`;
  if (s.lookup?.status === "pending") return "Asking the API what it knows of it…";
  if (s.lookup?.status === "error") return `The API lookup failed: ${s.lookup.message}`;
  if (s.lookup?.status === "none") return "The API knows no object by this designation.";
  return undefined;
}

/**
 * What may be off about a field star's values, from its record's flags, after how it was
 * placed: by its parallax, or by a model distance.
 */
function cautionsOf(s: FieldSelection): Caution[] {
  const record = s.star.record;
  const dr4 = s.release === "Gaia DR4";
  const cautions: Caution[] = [];
  if (record.modelDistance) {
    cautions.push({
      tone: "warn",
      text: "Placed by GSP-Phot's model distance, not a measured parallax: an estimate from its spectrum, parallax and photometry that leans on a prior and on stellar models.",
    });
  } else {
    cautions.push({
      tone: "info",
      text: dr4
        ? "Placed at 1000 / (parallax − ESA's zero-point), from its own parallax."
        : "Placed at 1000 / parallax, from its own parallax, with no zero-point correction.",
    });
  }
  if (record.distanceUncertain) {
    cautions.push({
      tone: "warn",
      text: record.modelDistance
        ? "GSP-Phot's 16th to 84th percentiles reach more than 10% either side of its distance."
        : "Its parallax is under 10 times its error, so its distance is uncertain by 10 to 20%.",
    });
  }
  if (record.ruwe) {
    cautions.push({
      tone: "warn",
      text: "RUWE over 1.4: its astrometric solution fits poorly, often from an unresolved companion, so its parallax may be off.",
    });
  }
  if (record.unreliableAstrometry) {
    cautions.push({ tone: "warn", text: "ESA flags its astrometry as unreliable." });
  }
  if (record.unreliableG) {
    cautions.push({
      tone: "warn",
      text: "ESA flags its G-band photometry as unreliable, so its brightness may be off.",
    });
  }
  return cautions;
}

/** A picked Gaia field star in the inspector: its cautions, its id and place, and a link. */
export function FieldStarCard({ selection }: { selection: FieldSelection }) {
  const { star, release, sourceId, lookup } = selection;
  const object = lookup?.status === "found" ? lookup.body.data : null;
  const [x, y, z] = star.record.position;
  return (
    <OverlayCard className="sm:gap-3">
      <Cautions items={cautionsOf(selection)} />
      <Facts
        columns={2}
        facts={[
          {
            label: `${release} source_id`,
            wide: true,
            value: sourceId?.toString() ?? "Loading…",
            source: `Its id in ${release}, read from the octree's ids for its node.`,
          },
          {
            label: "Galactic x, y, z",
            wide: true,
            value: `${figures(x)}, ${figures(y)}, ${figures(z)} pc`,
            source:
              "Parsecs from the Sun, as the octree places it: x toward the galactic center, y along the Sun's orbit, z toward the north galactic pole.",
          },
        ]}
      />
      {object && (
        <CardActions>
          <CloseUpButton id={object.id} />
          <LookupLink id={object.id} />
        </CardActions>
      )}
    </OverlayCard>
  );
}
