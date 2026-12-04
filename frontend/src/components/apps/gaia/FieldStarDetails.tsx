// A Gaia field star picked on the map (field/pick.ts): its values as the octree holds them,
// its Gaia designation (the octree's release, DR3 or DR4) once its node's ids load, and its
// name and type where the API knows the designation (GET /objects/{identifier}).
import { distanceModulusPc } from "@arcosmos/astronomy";
import { LoaderCircleIcon, XIcon } from "lucide-react";
import { Hint, ObjectLink, TypeBadge } from "#/components/apps/parts";
import type { Fact } from "#/components/apps/viewport/overlay";
import { Button } from "#/components/ui/button";
import type { FieldSample, GaiaRelease } from "./field/octree";
import type { FieldStar } from "./field/pick";
import { LookupLink } from "./StarDetails";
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

/** What the octree holds and how it placed its stars, for the card's last line. */
function sampleNote(release: GaiaRelease, sample: FieldSample | null) {
  const within =
    sample?.maxDistancePc != null
      ? ` within ${sample.maxDistancePc.toLocaleString("en-US")} pc of the Sun`
      : "";
  const sigma = sample?.minParallaxOverError ?? 5;
  if (sample?.modelDistances) {
    return `From the map's ${release} octree: every star${within} it can place, at 1000 / its corrected parallax where that is at least ${sigma} times its error, else at GSP-Phot's model distance. Its values are rounded as they merit.`;
  }
  return `From the map's ${release} octree${sample ? `: every star${within} whose parallax is at least ${sigma} times its error` : ""}, placed at 1000 / parallax with no zero-point correction. Its values are rounded as they merit.`;
}

/** The card under the map for a picked field star. */
export function FieldStarDetails({
  selection,
  sample,
  onClose,
}: {
  selection: FieldSelection;
  /** Which stars the octree holds, as its index says. */
  sample: FieldSample | null;
  onClose: () => void;
}) {
  const { star, release, sourceId, lookup } = selection;
  const v = valuesOf(star);
  const source = sourcesOf(selection);
  const record = star.record;
  const object = lookup?.status === "found" ? lookup.body.data : null;
  const designation = sourceId !== null ? designationOf(release, sourceId) : null;
  const [x, y, z] = record.position;
  const warnings = [
    record.modelDistance &&
      "Placed by a model distance (GSP-Phot), not a measured parallax: an estimate that leans on a prior and on stellar models.",
    record.ruwe &&
      "RUWE over 1.4: its astrometric solution fits poorly, so its parallax may be off.",
    record.distanceUncertain &&
      (record.modelDistance
        ? "GSP-Phot's 16th to 84th percentiles reach more than 10% either side of its distance."
        : "Its parallax is under 10 times its error, so its distance is uncertain by 10 to 20%."),
    record.unreliableAstrometry && "ESA flags its astrometry as unreliable.",
    record.unreliableG &&
      "ESA flags its G-band photometry as unreliable, so its brightness may be off.",
  ].filter((w): w is string => typeof w === "string");

  return (
    <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            {release} star
          </span>
          <h3 className="text-xl font-medium wrap-break-word">
            {object ? <ObjectLink object={object} /> : fieldTitle(selection)}
          </h3>
          {object && designation && (
            <span className="font-mono text-xs text-muted-foreground">{designation}</span>
          )}
          {object && <TypeBadge type={object.object_type} className="self-start" />}
          {lookup?.status === "pending" && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircleIcon className="size-3.5 animate-spin" />
              Asking the API what it knows of it…
            </p>
          )}
          {lookup?.status === "none" && (
            <p className="text-xs text-muted-foreground">
              The API knows no object by this designation, so the map&rsquo;s own record is all
              there is.
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Clear the pick" onClick={onClose}>
          <XIcon />
        </Button>
      </div>

      <div className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 xl:grid-cols-4">
          <Value label={`${release} source_id`}>
            <span className="font-mono text-xs">{sourceId?.toString() ?? "Loading…"}</span>
          </Value>
          <Value
            label={record.modelDistance ? "From the Sun (model)" : "From the Sun"}
            hint={source.distance}
          >
            {v.distance} <span className="text-muted-foreground">({v.distanceLy})</span>
          </Value>
          <Value label="Gaia G" hint={source.g}>
            {v.g ?? "None"}
          </Value>
          <Value label="Absolute G" hint={source.absG}>
            {v.absG ?? "None"}
          </Value>
          <Value label="BP − RP" hint={source.color}>
            {v.bpRp ?? "None"}
          </Value>
          <Value
            label="Galactic x, y, z"
            hint="Parsecs from the Sun: x toward the galactic center, y along the Sun's orbit, z toward the north galactic pole."
          >
            <span className="font-mono text-xs">
              {figures(x)}, {figures(y)}, {figures(z)} pc
            </span>
          </Value>
        </dl>
        {warnings.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-warm">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{sampleNote(release, sample)}</p>
      </div>

      {object && (
        <div className="flex flex-wrap gap-2 lg:col-start-1 lg:row-start-2">
          <LookupLink id={object.id} />
        </div>
      )}
    </div>
  );
}

function Value({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
        {label}
        {hint && <Hint label={`About ${label}`}>{hint}</Hint>}
      </dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}
