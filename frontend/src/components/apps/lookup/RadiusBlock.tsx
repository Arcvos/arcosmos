import type { CatalogInfo, DerivedValue, Measurement } from "api/rpc";
import { cn } from "cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import {
  formatMeasurement,
  formatUncertainty,
  quantityInfo,
  roundToSignificant,
  roundToUncertainty,
} from "#/components/apps/format";
import { Hint, ReferenceLink, SourceLabel } from "#/components/apps/parts";
import {
  modelPipeline,
  modelRadii,
  otherDistancePc,
  radiusEvidence,
  radiusMethodLabel,
  usableModelRadii,
  WHITE_DWARF_MODELS,
  type RadiusEvidence,
} from "#/components/apps/sizes/radius";
import { otherDistanceSentence } from "./summary";
import type { ObjectData } from "./types";

/** What each kind of derived radius is, for its hint. */
export const RADIUS_HINTS: Record<RadiusEvidence, string> = {
  measured:
    "Computed by Arcosmos, not published by a catalog: the star's measured angular diameter " +
    "at its distance, from its parallax or, where no parallax is precise enough, a distance " +
    "a publication gives. The uncertainty combines both published errors, and the value is " +
    "rounded to it. A star with an extended or pulsating surface has no single size: its " +
    "diameter depends on the wavelength observed.",
  estimated:
    "An estimate, computed by Arcosmos: no one has measured this star's angular diameter, so " +
    "it is JSDC's estimate from the star's brightness in several bands and its spectral type, " +
    "through relations calibrated on stars that have been measured, placed at the star's " +
    "distance. The uncertainty combines both published errors (JSDC's includes 2% for the " +
    "method's biases), and the value is rounded to it. Least reliable for supergiants, " +
    "unusual stars and close binaries.",
  inferred:
    "Inferred, not measured: computed by Arcosmos with the Stefan–Boltzmann law from the " +
    "luminosity and temperature one publication gives. No one has measured this star's " +
    "angular size. The luminosity depends on the distance and the dust its paper assumed, " +
    "and the temperature on a model atmosphere, so published values can differ widely. " +
    "Rounded to its uncertainty, or to three digits when the paper gives no errors.",
  model:
    "A model estimate from Gaia DR4, not a measurement: no one has measured or estimated " +
    "this star's angular diameter, so this is the radius ESA's pipelines fit. FLAME's comes " +
    "from stellar evolution models, given the star's luminosity and GSP-Phot's temperature; " +
    "GSP-Phot's from model spectra fitted to its BP/RP spectrum, parallax and photometry. " +
    "The range is the fit's 16th to 84th percentile, as ESA publishes it, and leaves out " +
    "the models' own errors. Each assumes a single star.",
};

const ASIDE: Record<RadiusEvidence, string> = {
  measured: "Computed",
  estimated: "Estimated",
  inferred: "Inferred",
  model: "Model",
};

/**
 * The object's size, when one is known, best evidence first: a radius the API derives from
 * a measured angular diameter, with the two measurements it was computed from; else a
 * radius a catalog publishes; else a radius the API derives from an estimated diameter or
 * infers from a luminosity and a temperature; else Gaia DR4's model radius, FLAME's before
 * GSP-Phot's. Every other radius follows, so a reader sees where they differ.
 *
 * A white dwarf's model radii aren't shown, and a line says why.
 */
export function RadiusBlock({
  object,
  catalogs,
  whiteDwarf,
}: {
  object: ObjectData;
  catalogs: CatalogInfo[];
  whiteDwarf: boolean;
}) {
  const derived = object.derived.find((d) => d.quantity === "radius");
  const published = object.measurements.filter((m) => m.quantity === "radius");
  // A planet of the Sun's has its shape too: the radius to its equator, and to a pole.
  const shape = object.measurements.filter(
    (m) => m.quantity === "equatorial_radius" || m.quantity === "polar_radius",
  );
  // Gaia DR4's model radii, FLAME's first: the lead only when nothing else is known.
  const models = usableModelRadii(object.measurements, { whiteDwarf });
  const unused = whiteDwarf && modelRadii(object.measurements).length > 0 ? <UnusedModels /> : null;
  if (!derived && published.length === 0 && models.length > 0) {
    return <ModelLead model={models[0]} others={models.slice(1)} catalogs={catalogs} />;
  }
  if (!derived && published.length === 0 && shape.length === 0) {
    return (
      unused && (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-muted-foreground">Radius</span>
          <p className="text-sm text-foreground/85">None known.</p>
          {unused}
        </div>
      )
    );
  }
  if (!derived && published.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <span className="text-xs text-muted-foreground">Radius</span>
        <ShapeList shape={shape} catalogs={catalogs} />
      </div>
    );
  }
  const evidence = derived ? radiusEvidence(derived) : null;
  // A published radius leads over an estimate or an inference; a measured one leads over all.
  const lead = derived && (evidence === "measured" || published.length === 0) ? derived : null;
  const others = lead ? published : published.slice(1);
  const aside = !lead && derived ? derived : null;
  const other = lead ? null : otherDistancePc(object, published[0]);

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {lead ? `Radius (${radiusMethodLabel(lead)})` : "Radius"}
        <Hint label="About the radius">
          {lead && evidence
            ? RADIUS_HINTS[evidence]
            : "As the catalog publishes it. The Measurements tab lists it with every other value."}
        </Hint>
      </span>
      {lead ? <DerivedValueText value={lead} /> : <PublishedValue value={published[0]} large />}
      {lead ? (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {lead.inputs.map((m, i) => (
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
      {other !== null && (
        <p className="text-xs text-muted-foreground">{otherDistanceSentence(other, "The")}</p>
      )}
      {(others.length > 0 || aside || models.length > 0) && (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {others.map((m, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span>Published</span>
              <PublishedValue value={m} />
              <Provenance measurement={m} catalogs={catalogs} />
            </li>
          ))}
          {aside && evidence && (
            <li className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span>{ASIDE[evidence]}</span>
              <DerivedValueText value={aside} small />
              <span>{radiusMethodLabel(aside).replace(/^(estimated|inferred), /, "")}</span>
              <Hint label="About this radius">{RADIUS_HINTS[evidence]}</Hint>
            </li>
          )}
          {models.map((m, i) => (
            <ModelItem key={`model-${i}`} model={m} catalogs={catalogs} />
          ))}
        </ul>
      )}
      {unused}
      {shape.length > 0 && <ShapeList shape={shape} catalogs={catalogs} />}
    </div>
  );
}

/** Why a white dwarf's model radii aren't among its radii, and where they are. */
function UnusedModels() {
  return (
    <p className="text-xs text-muted-foreground">
      Gaia DR4's model radii aren't used for a white dwarf: {WHITE_DWARF_MODELS}. The Measurements
      tab lists them.
    </p>
  );
}

/**
 * Gaia DR4's model radius as the only radius known, with its pipeline's note (FLAME's flags
 * among it), and any other pipeline's below.
 */
function ModelLead({
  model,
  others,
  catalogs,
}: {
  model: Measurement;
  others: Measurement[];
  catalogs: CatalogInfo[];
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        Radius (model estimate, {modelPipeline(model)})
        <Hint label="About the radius">{RADIUS_HINTS.model}</Hint>
      </span>
      <PublishedValue value={model} large />
      <p className="text-xs text-muted-foreground">
        <Provenance measurement={model} catalogs={catalogs} />
      </p>
      {model.note && <p className="text-xs text-muted-foreground italic">{model.note}</p>}
      {others.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {others.map((m, i) => (
            <ModelItem key={i} model={m} catalogs={catalogs} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** A model radius listed under a better one: "Model 0.15 R☉ … FLAME, Gaia DR4". */
function ModelItem({ model, catalogs }: { model: Measurement; catalogs: CatalogInfo[] }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span>{ASIDE.model}</span>
      <PublishedValue value={model} />
      <span>{modelPipeline(model)}</span>
      <Provenance measurement={model} catalogs={catalogs} />
      <Hint label="About this radius">{RADIUS_HINTS.model}</Hint>
    </li>
  );
}

/** An equatorial and a polar radius, each as published, with where it comes from. */
function ShapeList({ shape, catalogs }: { shape: Measurement[]; catalogs: CatalogInfo[] }) {
  return (
    <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
      {shape.map((m, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span>{m.quantity === "equatorial_radius" ? "Equatorial" : "Polar"}</span>
          <PublishedValue value={m} />
          <Provenance measurement={m} catalogs={catalogs} />
        </li>
      ))}
    </ul>
  );
}

const LARGE =
  "flex w-fit flex-wrap items-baseline gap-x-2 text-lg font-semibold tabular-nums wrap-anywhere";
const SMALL =
  "inline-flex flex-wrap items-baseline gap-x-1.5 font-semibold tabular-nums text-foreground/85";

/** A published value and its uncertainty, in full. */
function PublishedValue({ value: m, large = false }: { value: Measurement; large?: boolean }) {
  const uncertainty = formatUncertainty(m.uncertainty);
  return (
    <span className={large ? LARGE : SMALL}>
      <span>{formatMeasurement(m)}</span>
      {uncertainty && (
        <span className={cn("font-normal", large && "text-sm text-muted-foreground")}>
          {uncertainty}
        </span>
      )}
    </span>
  );
}

/**
 * A value the API computed, rounded to its uncertainty, with the value as computed on hover.
 * Without an uncertainty (its inputs were published without errors), it is rounded to three
 * significant digits and marked as approximate.
 */
function DerivedValueText({ value: d, small = false }: { value: DerivedValue; small?: boolean }) {
  const full = formatMeasurement(d);
  const fullUncertainty = formatUncertainty(d.uncertainty);
  const byError = d.uncertainty ? roundToUncertainty(d.value, d.uncertainty.value) : null;
  const approximate = d.uncertainty === null;
  const value = byError
    ? formatMeasurement({ value: byError.value, unit: d.unit })
    : approximate
      ? `≈ ${formatMeasurement({ value: roundToSignificant(d.value), unit: d.unit })}`
      : full;
  const error = byError ? `± ${byError.error}` : fullUncertainty;
  const size = small ? SMALL : LARGE;
  const shown = (
    <>
      <span>{value}</span>
      {error && (
        <span className={cn("font-normal", !small && "text-sm text-muted-foreground")}>
          {error}
        </span>
      )}
    </>
  );
  if (!byError && !approximate) return <span className={size}>{shown}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className={`${size} cursor-help rounded-sm`}>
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
