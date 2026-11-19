import type { CatalogInfo, DerivedValue, Measurement } from "api/rpc";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import {
  formatMeasurement,
  formatUncertainty,
  quantityInfo,
  roundToUncertainty,
} from "#/components/apps/format";
import { Hint, ReferenceLink, SourceLabel } from "#/components/apps/parts";
import type { ObjectData } from "./types";

/**
 * The object's size, when one is known. A radius the API derives from a measured angular
 * diameter comes first, with the two measurements it was computed from; otherwise a radius a
 * catalog publishes. Any other published radius follows, so a reader sees where they differ.
 */
export function RadiusBlock({ object, catalogs }: { object: ObjectData; catalogs: CatalogInfo[] }) {
  const derived = object.derived.find((d) => d.quantity === "radius");
  const published = object.measurements.filter((m) => m.quantity === "radius");
  if (!derived && published.length === 0) return null;
  const others = derived ? published : published.slice(1);

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        Radius{derived && " (from angular diameter and parallax)"}
        <Hint label="About the radius">
          {derived
            ? "Computed by Arcosmos, not published by a catalog: the star's measured angular " +
              "diameter at the distance its parallax gives. The uncertainty combines both " +
              "published errors, and the value is rounded to it. A star with an extended or " +
              "pulsating surface has no single size: its diameter depends on the wavelength observed."
            : "As the catalog publishes it. The Measurements tab lists it with every other value."}
        </Hint>
      </span>
      {derived ? (
        <DerivedValueText value={derived} />
      ) : (
        <PublishedValue value={published[0]} large />
      )}
      {derived ? (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {derived.inputs.map((m, i) => (
            <li key={i}>
              <Input measurement={m} catalogs={catalogs} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          <Provenance measurement={published[0]} catalogs={catalogs} />
        </p>
      )}
      {others.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {others.map((m, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span>Published</span>
              <PublishedValue value={m} />
              <Provenance measurement={m} catalogs={catalogs} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const LARGE =
  "flex w-fit flex-wrap items-baseline gap-x-3 font-mono text-lg tabular-nums wrap-anywhere";
const SMALL =
  "inline-flex flex-wrap items-baseline gap-x-1.5 font-mono tabular-nums text-foreground/85";

/** A published value and its uncertainty, in full. */
function PublishedValue({ value: m, large = false }: { value: Measurement; large?: boolean }) {
  const uncertainty = formatUncertainty(m.uncertainty);
  return (
    <span className={large ? LARGE : SMALL}>
      <span>{formatMeasurement(m)}</span>
      {uncertainty && (
        <span className={large ? "text-sm text-muted-foreground" : ""}>{uncertainty}</span>
      )}
    </span>
  );
}

/**
 * A value the API computed, rounded to its uncertainty, with the value as computed on hover.
 * Without an uncertainty to round to, it is printed in full.
 */
function DerivedValueText({ value: d }: { value: DerivedValue }) {
  const full = formatMeasurement(d);
  const fullUncertainty = formatUncertainty(d.uncertainty);
  const rounded = d.uncertainty ? roundToUncertainty(d.value, d.uncertainty.value) : null;
  const shown = (
    <>
      <span>{rounded ? formatMeasurement({ value: rounded.value, unit: d.unit }) : full}</span>
      {(rounded || fullUncertainty) && (
        <span className="text-sm text-muted-foreground">
          {rounded ? `± ${rounded.error}` : fullUncertainty}
        </span>
      )}
    </>
  );
  if (!rounded) return <span className={LARGE}>{shown}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className={`${LARGE} cursor-help rounded-sm`}>
          {shown}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        As computed:{" "}
        <span className="font-mono">
          {full} {fullUncertainty}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}

/** One input of a derived radius: what it is, its value, how it was measured, and where from. */
function Input({
  measurement: m,
  catalogs,
}: {
  measurement: Measurement;
  catalogs: CatalogInfo[];
}) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span>{quantityInfo(m.quantity).label}</span>
      <PublishedValue value={m} />
      {m.basis && <span>{m.basis}</span>}
      <Provenance measurement={m} catalogs={catalogs} />
    </span>
  );
}

function Provenance({
  measurement: m,
  catalogs,
}: {
  measurement: Measurement;
  catalogs: CatalogInfo[];
}) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <SourceLabel source={m.source} catalogs={catalogs} />
      {m.quality && <span>Quality {m.quality}</span>}
      {m.reference && <ReferenceLink reference={m.reference} />}
    </span>
  );
}
