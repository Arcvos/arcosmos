// A Gaia field star picked on the map (field/pick.ts): its values as the octree holds them,
// its Gaia DR3 designation once its node's ids load, and its name and type where the API
// knows the designation (GET /objects/{identifier}).
import { LoaderCircleIcon, XIcon } from "lucide-react";
import { Hint, ObjectLink, TypeBadge } from "#/components/apps/parts";
import type { Fact } from "#/components/apps/viewport/overlay";
import { Button } from "#/components/ui/button";
import type { FieldSample } from "./field/octree";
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

/** A field star picked: the star, its Gaia DR3 source_id once known, and its lookup. */
export interface FieldSelection {
  kind: "field";
  key: string;
  star: FieldStar;
  sourceId: bigint | null;
  /** Why its id didn't load, if it didn't. */
  idError: string | null;
  lookup: FieldLookup | null;
}

/** Its designation, as Gaia DR3 names it. */
export function designationOf(sourceId: bigint) {
  return `Gaia DR3 ${sourceId}`;
}

/** Its name: the API's where it knows the star, else its designation, else a placeholder. */
export function fieldTitle(s: FieldSelection) {
  if (s.lookup?.status === "found") return s.lookup.body.data.canonical_name;
  return s.sourceId !== null ? designationOf(s.sourceId) : "A Gaia DR3 star";
}

/** Three significant figures, as the octree's distances merit (parallax over error ≥ 5). */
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
    g: hasG ? (absG + 5 * Math.log10(pc / 10)).toFixed(2) : null,
    absG: hasG ? absG.toFixed(2) : null,
    bpRp: bpRp === null ? null : bpRp.toFixed(3),
  };
}

const DISTANCE_SOURCE =
  "Gaia DR3: 1000 / parallax, as the map's octree places it. Its parallax is at least 5 times its error (10 unless noted).";
const G_SOURCE =
  "Gaia DR3's G, from the octree's absolute G and distance, to the hundredth of a magnitude.";
const ABS_G_SOURCE =
  "Derived from Gaia DR3: G + 5 log₁₀(parallax / mas) − 10, no extinction correction. Rounded.";
const COLOR_SOURCE = "Gaia DR3's BP − RP, to the millimagnitude the octree keeps.";

/** The panel's key values for a picked field star (ViewportPanel's facts). */
export function fieldFacts(s: FieldSelection): Fact[] {
  const v = valuesOf(s.star);
  return [
    { label: "From the Sun", value: v.distance, extra: v.distanceLy, source: DISTANCE_SOURCE },
    { label: "Gaia G", value: v.g ?? "—", source: G_SOURCE },
    { label: "Absolute G", value: v.absG ?? "—", source: ABS_G_SOURCE },
    { label: "BP − RP", value: v.bpRp ?? "—", source: COLOR_SOURCE },
  ];
}

/** A line under the panel's title: its designation under a name, or how the lookup went. */
export function fieldNote(s: FieldSelection): React.ReactNode {
  if (s.idError) return `Its Gaia DR3 id didn't load: ${s.idError}`;
  if (s.sourceId === null) return "Loading its Gaia DR3 id…";
  if (s.lookup?.status === "pending") return "Asking the API what it knows of it…";
  if (s.lookup?.status === "error") return `The API lookup failed: ${s.lookup.message}`;
  if (s.lookup?.status === "none") return "The API knows no object by this designation.";
  return undefined;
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
  const { star, sourceId, lookup } = selection;
  const v = valuesOf(star);
  const object = lookup?.status === "found" ? lookup.body.data : null;
  const designation = sourceId !== null ? designationOf(sourceId) : null;
  const [x, y, z] = star.record.position;

  return (
    <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Gaia DR3 star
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
          <Value label="Gaia DR3 source_id">
            <span className="font-mono text-xs">{sourceId?.toString() ?? "Loading…"}</span>
          </Value>
          <Value label="From the Sun" hint={DISTANCE_SOURCE}>
            {v.distance} <span className="text-muted-foreground">({v.distanceLy})</span>
          </Value>
          <Value label="Gaia G" hint={G_SOURCE}>
            {v.g ?? "None"}
          </Value>
          <Value label="Absolute G" hint={ABS_G_SOURCE}>
            {v.absG ?? "None"}
          </Value>
          <Value label="BP − RP" hint={COLOR_SOURCE}>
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
        {(star.record.ruwe || star.record.poeUnder10) && (
          <ul className="flex flex-col gap-1 text-xs text-warm">
            {star.record.ruwe && (
              <li>
                RUWE over 1.4: its astrometric solution fits poorly, so its parallax may be off.
              </li>
            )}
            {star.record.poeUnder10 && (
              <li>
                Its parallax is under 10 times its error, so its distance is uncertain by 10 to 20%.
              </li>
            )}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          From the map&rsquo;s Gaia DR3 octree
          {sample
            ? `: every star within ${sample.maxDistancePc.toLocaleString("en-US")} pc of the Sun whose parallax is at least ${sample.minParallaxOverError} times its error`
            : ""}
          , placed at 1000 / parallax with no zero-point correction. Its values are rounded as they
          merit.
        </p>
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
