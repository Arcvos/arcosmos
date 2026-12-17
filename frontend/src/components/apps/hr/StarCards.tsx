import { Link } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import { ArrowDownIcon, ArrowRightIcon, DownloadIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import { formatDec, formatRa, roundToUncertainty } from "#/components/apps/format";
import { derivedDistanceNote } from "#/components/apps/lookup/summary";
import { designation, parallaxIsPoor, starName } from "#/components/apps/neighborhood/stars";
import type { NearbyStar } from "#/components/apps/neighborhood/types";
import { QuantityValue, type Quantity } from "#/components/apps/neighborhood/values";
import { Hint, ObjectLink, SourceLabel, TypeBadge } from "#/components/apps/parts";
import { Eyebrow, Facts, OverlayCard } from "#/components/apps/viewport/overlay";
import { Button } from "#/components/ui/button";
import type { Luminary } from "./bright";
import { saveFile, selectionCsv } from "./export";
import type { Box, Census } from "./plot";
import { SUN } from "./scales";
import { SkyInset } from "./SkyInset";
import type { Plotted } from "./plot";
import type { RecordState } from "./useStars";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";

/** Where the Sun's values come from, wherever they're shown. */
const SUN_SOURCE =
  "Casagrande & VandenBerg (2018, MNRAS 479, L102). The Sun is in no catalog with a Gaia magnitude, so the diagram marks it by these.";

/** What's picked, as the cards show it. */
export type Picked =
  | { kind: "sun" }
  /** One of the brightest stars, marked from Hipparcos. */
  | { kind: "bright"; luminary: Luminary }
  | {
      kind: "star";
      /** Its name or designation, from the stream: shown while its record loads. */
      label: string;
      /** Placed by CNS5's values from Hipparcos, not Gaia's. */
      converted: boolean;
      record: RecordState | null;
    };

/**
 * A value the API derives, rounded to its uncertainty, since its further digits mean
 * nothing; the value as computed shows on hover. Published values are printed in full
 * instead (QuantityValue).
 */
function DerivedValue({ q }: { q: Quantity | null | undefined }) {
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
      <span className="text-[11px] text-muted-foreground">± {rounded.error}</span>
    </span>
  );
}

function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon-xs" aria-label={label} onClick={onClick}>
      <XIcon />
    </Button>
  );
}

/**
 * The picked star over the bottom of the diagram: its name and the two values that place
 * it. The card under the diagram has every value.
 */
export function PickSummary({
  picked,
  fullscreen,
  onClose,
}: {
  picked: Picked;
  fullscreen: boolean;
  onClose: () => void;
}) {
  if (picked.kind === "sun") {
    return (
      <OverlayCard className="w-full">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <Eyebrow>Picked star</Eyebrow>
            <p className="font-medium">Sun</p>
          </div>
          <ClearButton label="Clear the pick" onClick={onClose} />
        </div>
        <Facts
          columns={2}
          facts={[
            { label: "Absolute G", value: SUN.absoluteG, source: SUN_SOURCE },
            { label: "BP − RP", value: SUN.bpRp, source: SUN_SOURCE },
          ]}
        />
      </OverlayCard>
    );
  }
  if (picked.kind === "bright") {
    const { luminary } = picked;
    const estimate = luminary.star.photometry.gaia_estimate;
    return (
      <OverlayCard className="w-full">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <Eyebrow>Picked star · from Hipparcos</Eyebrow>
            <p className="font-medium wrap-break-word">{luminary.label}</p>
          </div>
          <ClearButton label="Clear the pick" onClick={onClose} />
        </div>
        <Facts
          columns={2}
          facts={[
            {
              label: "Absolute G (estimated)",
              value: <DerivedValue q={estimate?.absolute_g_mag} />,
              source: ESTIMATE_SOURCE,
            },
            {
              label: "BP − RP (estimated)",
              value: <DerivedValue q={estimate?.bp_rp} />,
              source: ESTIMATE_SOURCE,
            },
            {
              label: "From the Sun",
              value: <DerivedValue q={luminary.star.distance_from_sun} />,
            },
            { label: "Hp", value: <QuantityValue q={luminary.star.photometry.hp_mag} /> },
          ]}
        />
        {!fullscreen && (
          <Button asChild variant="ghost" size="xs" className="self-start text-nebula-soft">
            <a href="#star-details">
              All its values
              <ArrowDownIcon data-icon="inline-end" />
            </a>
          </Button>
        )}
      </OverlayCard>
    );
  }
  const { record } = picked;
  const star = record?.status === "done" ? record.star : null;
  const ph = star?.photometry;
  return (
    <OverlayCard className="w-full">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Eyebrow>Picked star</Eyebrow>
          <p className="font-medium wrap-break-word">{star ? starName(star) : picked.label}</p>
        </div>
        <ClearButton label="Clear the pick" onClick={onClose} />
      </div>
      {(!record || record.status === "pending") && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <LoaderCircleIcon className="size-3.5 animate-spin" />
          Asking the API for its record…
        </p>
      )}
      {record?.status === "error" && <p className="text-xs text-destructive">{record.message}</p>}
      {star && ph && (
        <Facts
          columns={2}
          facts={[
            picked.converted
              ? {
                  label: "Absolute G (Hipparcos)",
                  value: <QuantityValue q={ph.absolute_g_mag_from_hip} />,
                }
              : { label: "Absolute G", value: <QuantityValue q={ph.absolute_g_mag} /> },
            picked.converted
              ? { label: "G − RP (Hipparcos)", value: <QuantityValue q={ph.g_rp_from_hip} /> }
              : { label: "BP − RP", value: <QuantityValue q={ph.bp_rp} /> },
            { label: "From the Sun", value: <QuantityValue q={star.distance_from_sun} /> },
            { label: "Planets", value: star.planet_count },
          ]}
        />
      )}
      {star && !fullscreen && (
        <Button asChild variant="ghost" size="xs" className="self-start text-nebula-soft">
          <a href="#star-details">
            All its values
            <ArrowDownIcon data-icon="inline-end" />
          </a>
        </Button>
      )}
    </OverlayCard>
  );
}

/** A range of a quantity, as the selection card prints it. */
function range(from: number, to: number) {
  return `${Number(from.toFixed(2))} to ${Number(to.toFixed(2))}`;
}

/**
 * The selected box over the bottom of the diagram: how many stars it holds, and where
 * they are in space.
 */
export function SelectionSummary({
  plotted,
  mask,
  selection,
  census,
  reach,
  onClose,
}: {
  plotted: Plotted;
  mask: Uint8Array;
  selection: Box;
  census: Census;
  /** How far the shown stars reach, parsecs. */
  reach: number;
  onClose: () => void;
}) {
  const share = census.shown > 0 ? (100 * census.selected) / census.shown : 0;
  return (
    <OverlayCard className="w-full sm:flex-row sm:items-stretch sm:gap-3.5">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <Eyebrow>Selection</Eyebrow>
            <p className="font-medium">
              {census.selected.toLocaleString("en-US")} {census.selected === 1 ? "star" : "stars"}
            </p>
          </div>
          <ClearButton label="Clear the selection" onClick={onClose} />
        </div>
        <p className="font-mono text-[11px] leading-relaxed text-muted-foreground tabular-nums">
          {share >= 0.1 ? share.toFixed(1) : share.toPrecision(1)}% of those plotted
          <br />
          BP − RP {range(selection.x0, selection.x1)}
          <br />
          Absolute G {range(selection.y0, selection.y1)}
        </p>
        <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
          Where they are, around the Sun
          <Hint label="About the map of the selection">
            Each selected star at its place in space, out to {Math.round(reach)} pc, with the Sun at
            the middle and the galactic plane as the ellipse. Drag to turn it. Stars of one kind are
            scattered among all the others, not gathered in one place.
          </Hint>
        </p>
        <Button
          variant="ghost"
          size="xs"
          className="self-start text-nebula-soft"
          disabled={census.selected === 0}
          title="The selected stars as a CSV file: catalog, record, name, color, absolute G, distance, parallax over error and planet count, as the diagram holds them"
          onClick={() =>
            saveFile(
              selectionCsv(plotted, mask, selection),
              "hr-selection.csv",
              "text/csv;charset=utf-8",
            )
          }
        >
          <DownloadIcon data-icon="inline-start" />
          Download as CSV
        </Button>
      </div>
      <div className="w-32 shrink-0 self-center sm:w-36">
        <SkyInset plotted={plotted} mask={mask} selection={selection} reach={reach} />
      </div>
    </OverlayCard>
  );
}

function Fact({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

const CARD = "grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]";
const FACTS = "grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 xl:grid-cols-4";

function CardEyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">{children}</span>
  );
}

/** The Sun's card under the diagram: the reference values it's marked by. */
export function SunDetails({ onClose }: { onClose: () => void }) {
  return (
    <div className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <CardEyebrow>Picked star</CardEyebrow>
          <h3 className="text-xl font-medium">
            <Link
              to="/apps/lookup"
              search={{ q: "Sun" }}
              className="underline-offset-3 hover:text-nebula-soft hover:underline"
            >
              Sun
            </Link>
          </h3>
        </div>
        <ClearButton label="Clear the pick" onClick={onClose} />
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <dl className={FACTS}>
          <Fact label="Absolute G">
            <span className="font-mono">{SUN.absoluteG}</span>
          </Fact>
          <Fact label="BP − RP">
            <span className="font-mono">{SUN.bpRp}</span>
          </Fact>
        </dl>
        <p className="text-xs text-muted-foreground">
          Reference values, not a catalog's: {SUN_SOURCE} Every luminosity on the right-hand axis is
          given against it.
        </p>
      </div>
    </div>
  );
}

/** Where an estimated G or BP − RP comes from, wherever one is shown. */
const ESTIMATE_SOURCE =
  "Estimated by the API from Hipparcos's Hp magnitude and colors, by Gaia EDR3's published relations between the two catalogs (Riello et al. 2021, A&A 649, A3). Not a Gaia measurement.";

/**
 * The card under the diagram of one of the brightest stars, marked from Hipparcos: its
 * Hipparcos values as published, and the estimates that place it.
 */
export function BrightDetails({
  luminary,
  catalogs,
  onClose,
}: {
  luminary: Luminary;
  catalogs: CatalogInfo[];
  onClose: () => void;
}) {
  const { star } = luminary;
  const { object, position, photometry: ph } = star;
  const estimate = ph.gaia_estimate;
  return (
    <div className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <CardEyebrow>Picked star · from Hipparcos</CardEyebrow>
          <h3 className="text-xl font-medium wrap-break-word">
            {object ? <ObjectLink object={object} /> : luminary.label}
          </h3>
          <span className="font-mono text-xs text-muted-foreground">HIP {star.hip}</span>
          {object ? (
            <TypeBadge type={object.object_type} className="self-start" />
          ) : (
            <p className="text-xs text-muted-foreground">
              No Arcosmos object is linked to this catalog row yet.
            </p>
          )}
        </div>
        <ClearButton label="Clear the pick" onClick={onClose} />
      </div>

      <div className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <dl className={FACTS}>
          <Fact
            label={
              <>
                Absolute G, estimated
                <Hint label="About the estimated absolute G">
                  The estimated G less the distance modulus at its distance from the Sun, with no
                  extinction correction. Its uncertainty is the estimate's and the distance's
                  together. It places the star up and down the diagram.
                </Hint>
              </>
            }
          >
            <DerivedValue q={estimate?.absolute_g_mag} />
          </Fact>
          <Fact
            label={
              <>
                BP − RP, estimated
                <Hint label="About the estimated BP − RP">
                  {ESTIMATE_SOURCE} From V − I; its uncertainty is the relation's scatter.
                </Hint>
              </>
            }
          >
            <DerivedValue q={estimate?.bp_rp} />
          </Fact>
          <Fact
            label={
              <>
                G, estimated
                <Hint label="About the estimated G">
                  {ESTIMATE_SOURCE} Hp plus G − Hp from{" "}
                  {estimate?.g_mag.from === "b_v" ? "B − V" : "V − I"}, whichever of the two colors
                  gives the smaller uncertainty.
                </Hint>
              </>
            }
          >
            <DerivedValue q={estimate?.g_mag} />
          </Fact>
          <Fact
            label={
              <>
                From the Sun
                <Hint label="About the distance">
                  {derivedDistanceNote(star.distance_from_sun, catalogs)}
                  {star.object && " Its own page gives the same."}
                </Hint>
              </>
            }
          >
            <DerivedValue q={star.distance_from_sun} />
          </Fact>
          <Fact label="Parallax (Hipparcos)">
            <QuantityValue q={star.parallax} />
          </Fact>
          <Fact label="Hp (Hipparcos)">
            <QuantityValue q={ph.hp_mag} />
          </Fact>
          <Fact label="B − V">
            <QuantityValue q={ph.b_v} />
          </Fact>
          <Fact label="V − I">
            <QuantityValue q={ph.v_i} />
          </Fact>
          <Fact label="Position (ICRS)">
            <span className="flex min-w-0 flex-col font-mono text-xs tabular-nums wrap-anywhere">
              <span>
                {position.ra}°, {position.dec}°
              </span>
              <span className="text-muted-foreground">
                {formatRa(position.ra)} {formatDec(position.dec)}
                {position.epoch !== null && ` · J${position.epoch}`}
              </span>
            </span>
          </Fact>
          <Fact label="From">
            <SourceLabel source={star.source} catalogs={catalogs} />
          </Fact>
        </dl>
        <p className="text-xs text-muted-foreground">
          The nearby-stars catalogs don't hold this star: it is beyond them, or too bright for Gaia.
          Its parallax, Hp and colors are Hipparcos's, as published; its distance is the one its own
          page gives, which can be another catalog's. Its place on the diagram is an estimate of
          what Gaia would have measured, and the bars through its mark are one sigma. Dust dims and
          reddens a star this far away, sometimes by several tenths of a magnitude, and nothing here
          corrects for it.
        </p>
      </div>

      {object && (
        <div className="flex flex-wrap gap-2 lg:col-start-1 lg:row-start-2">
          <Button asChild variant="outline" size="sm">
            <Link {...objectLink(idPath(object))}>
              Look it up
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="text-nebula-soft">
            <Link to="/apps/sizes" search={{ a: "Sun", b: object.id }}>
              Its size beside the Sun
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}

/** A picked star's card under the diagram: every value the API gives for it, as published. */
export function StarDetails({
  star,
  converted,
  catalogs,
  onClose,
}: {
  star: NearbyStar;
  converted: boolean;
  catalogs: CatalogInfo[];
  onClose: () => void;
}) {
  const { photometry: ph, object, position } = star;
  const poor = parallaxIsPoor(star);
  const name = starName(star);
  const otherName = object ? designation(star.designations) : null;
  return (
    <div className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <CardEyebrow>Picked star</CardEyebrow>
          <h3 className="text-xl font-medium wrap-break-word">
            {object ? <ObjectLink object={object} /> : name}
          </h3>
          {otherName && otherName !== name && (
            <span className="font-mono text-xs text-muted-foreground">{otherName}</span>
          )}
          {object ? (
            <TypeBadge type={object.object_type} className="self-start" />
          ) : (
            <p className="text-xs text-muted-foreground">
              No Arcosmos object is linked to this catalog row yet.
            </p>
          )}
        </div>
        <ClearButton label="Clear the pick" onClick={onClose} />
      </div>

      <div className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <dl className={FACTS}>
          <Fact
            label={
              <>
                Absolute G
                <Hint label="About absolute G">
                  Derived by the API: G + 5 log₁₀(parallax / mas) − 10
                  {converted ? ", from the G from Hipparcos" : ""}, with no extinction correction.
                  It places the star up and down the diagram.
                </Hint>
              </>
            }
          >
            <QuantityValue q={converted ? ph.absolute_g_mag_from_hip : ph.absolute_g_mag} />
          </Fact>
          {converted ? (
            <>
              <Fact
                label={
                  <>
                    G − RP from Hipparcos
                    <Hint label="About G − RP from Hipparcos">
                      CNS5's color from Hipparcos V and I. The diagram places the star at the BP −
                      RP of a main-sequence star at the temperature this color gives.
                    </Hint>
                  </>
                }
              >
                <QuantityValue q={ph.g_rp_from_hip} />
              </Fact>
              <Fact label="G from Hipparcos">
                <QuantityValue q={ph.g_mag_from_hip} />
              </Fact>
            </>
          ) : (
            <>
              <Fact label="BP − RP">
                <QuantityValue q={ph.bp_rp} />
              </Fact>
              <Fact label="Gaia G">
                <QuantityValue q={ph.g_mag} />
              </Fact>
            </>
          )}
          <Fact label="From the Sun">
            <QuantityValue q={star.distance_from_sun} />
          </Fact>
          <Fact
            label={
              <>
                Parallax
                {poor && (
                  <Hint label="About this parallax">
                    Its error is over 20% of the parallax, so the star's distance, and with it its
                    absolute magnitude, is uncertain.
                  </Hint>
                )}
              </>
            }
          >
            <QuantityValue q={star.parallax} className={poor ? "text-warm" : undefined} />
          </Fact>
          <Fact label="Position (ICRS)">
            {position ? (
              <span className="flex min-w-0 flex-col font-mono text-xs tabular-nums wrap-anywhere">
                <span>
                  {position.ra}°, {position.dec}°
                </span>
                <span className="text-muted-foreground">
                  {formatRa(position.ra)} {formatDec(position.dec)}
                  {position.epoch !== null && ` · J${position.epoch}`}
                </span>
              </span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </Fact>
          <Fact label="Planets">
            <span className="font-mono">{star.planet_count}</span>
          </Fact>
          <Fact label="From">
            <SourceLabel source={star.source} catalogs={catalogs} />
          </Fact>
        </dl>
        {converted && (
          <p className="text-xs text-muted-foreground">
            No Gaia G: the star is too bright for Gaia. Its G and color are CNS5's estimates from
            Hipparcos photometry, and its place across the diagram is converted from them.
          </p>
        )}
      </div>

      {object && (
        <div className="flex flex-wrap gap-2 lg:col-start-1 lg:row-start-2">
          <Button asChild variant="outline" size="sm">
            <Link {...objectLink(idPath(object))}>
              Look it up
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="text-nebula-soft">
            <Link to="/apps/neighborhood" search={{ q: object.id }}>
              Its neighborhood
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="text-nebula-soft">
            <Link to="/apps/sizes" search={{ a: "Sun", b: object.id }}>
              Its size beside the Sun
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
          {star.planet_count > 0 && (
            <Button asChild variant="ghost" size="sm" className="text-nebula-soft">
              <Link to="/apps/system" search={{ q: object.id }}>
                System viewer
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
