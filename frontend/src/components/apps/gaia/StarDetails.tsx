import { Link } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import { ArrowRightIcon, CircleAlertIcon, LoaderCircleIcon, RulerIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { formatDec, formatRa, roundToUncertainty } from "#/components/apps/format";
import { Hint, ObjectLink, SourceLabel, TypeBadge } from "#/components/apps/parts";
import type { Fact as PanelFact } from "#/components/apps/viewport/overlay";
import { Button } from "#/components/ui/button";
import type { Luminary } from "./bright";
import { designation, parallaxIsPoor, starName } from "./stars";
import type { DistanceBody, NearbyCenter, NearbyStar } from "./types";
import { QuantityValue, type Quantity } from "./values";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";

/** A distance being measured from the picked star to another, by GET /objects/{a}/distance/{b}. */
export type Measurement =
  | { to: NearbyStar; status: "pending" }
  | { to: NearbyStar; status: "done"; body: DistanceBody }
  | { to: NearbyStar; status: "error"; message: string };

function Fact({
  label,
  children,
  className,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function Position({
  position,
}: {
  position: { ra: number; dec: number; epoch: number | null } | null;
}) {
  if (!position) return <span className="text-muted-foreground">The origin: it's the Sun</span>;
  return (
    <span className="flex min-w-0 flex-col font-mono text-xs tabular-nums wrap-anywhere">
      <span>
        {position.ra}°, {position.dec}°
      </span>
      <span className="text-muted-foreground">
        {formatRa(position.ra)} {formatDec(position.dec)}
        {position.epoch !== null && ` · J${position.epoch}`}
      </span>
    </span>
  );
}

/**
 * The card under the map: on wide screens, the star's name and actions in a narrow column
 * and its values across the rest; on narrow ones, name, values, then actions.
 */
const CARD = "grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]";
const FACTS = "grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 xl:grid-cols-4";
/** The values' place on wide screens: the right column, beside the name and the actions. */
const FACTS_PLACE = "flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1";

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">{children}</span>
  );
}

/**
 * An object the API placed: the Sun, the map's origin, until a star is picked; or a star
 * searched for that the map doesn't draw as one of its own.
 */
export function CenterDetails({
  center,
  catalogs,
  eyebrow,
  onClose,
}: {
  center: NearbyCenter;
  catalogs: CatalogInfo[];
  eyebrow: string;
  /** Clears the pick, for a searched star. */
  onClose?: () => void;
}) {
  return (
    <div className={CARD}>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <Eyebrow>{eyebrow}</Eyebrow>
          {onClose && (
            <Button variant="ghost" size="icon-sm" aria-label="Clear the pick" onClick={onClose}>
              <XIcon />
            </Button>
          )}
        </div>
        <h3 className="text-xl font-medium">
          <ObjectLink object={center.object} />
        </h3>
        <TypeBadge type={center.object.object_type} className="self-start" />
      </div>
      <div className={FACTS_PLACE}>
        <dl className={FACTS}>
          <Fact label="Distance from the Sun">
            <QuantityValue q={center.distance_from_sun} />
          </Fact>
          <Fact label="Position (ICRS)">
            <Position position={center.position} />
          </Fact>
          <Fact label="From">
            <SourceLabel source={center.source} catalogs={catalogs} />
          </Fact>
        </dl>
        <p className="text-sm text-muted-foreground">
          Pick any star on the map, Gaia&rsquo;s included, or one in the table, to see its values
          here and in the panel. Search a star to fly to it.
        </p>
      </div>
    </div>
  );
}

/** A picked star of the map's own: what the API gives for it, links, and measuring to another. */
export function StarDetails({
  star,
  catalogs,
  measuring,
  measurement,
  onMeasure,
  onClose,
}: {
  star: NearbyStar;
  catalogs: CatalogInfo[];
  measuring: boolean;
  measurement: Measurement | null;
  onMeasure: (on: boolean) => void;
  onClose: () => void;
}) {
  const { photometry: ph, object } = star;
  // No Gaia G, but CNS5's from Hipparcos: shown in Gaia's place, and named as such.
  const fromHip = ph.g_mag === null && ph.g_mag_from_hip !== null;
  const poor = parallaxIsPoor(star);
  const name = starName(star);
  const otherName = object ? designation(star.designations) : null;

  return (
    <div className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Eyebrow>Picked star</Eyebrow>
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
        <Button variant="ghost" size="icon-sm" aria-label="Clear the pick" onClick={onClose}>
          <XIcon />
        </Button>
      </div>

      <div className={FACTS_PLACE}>
        <dl className={FACTS}>
          <Fact label="From the Sun">
            <QuantityValue q={star.distance_from_sun} />
          </Fact>
          <Fact
            label={
              <>
                Parallax
                {poor && (
                  <Hint label="About this parallax">
                    Its error is over 20% of the parallax, so 1000 / parallax, which places the
                    star, is biased and its distances are uncertain.
                  </Hint>
                )}
              </>
            }
          >
            <QuantityValue q={star.parallax} className={poor ? "text-warm" : undefined} />
          </Fact>
          <Fact label="Position (ICRS)">
            <Position position={star.position} />
          </Fact>
          {fromHip ? (
            <>
              <Fact
                label={
                  <>
                    G from Hipparcos
                    <Hint label="About G from Hipparcos">
                      CNS5's estimate: Hipparcos's Hp magnitude converted to the G band. Not a Gaia
                      measurement.
                    </Hint>
                  </>
                }
              >
                <QuantityValue q={ph.g_mag_from_hip} />
              </Fact>
              <Fact
                label={
                  <>
                    G − RP from Hipparcos
                    <Hint label="About G − RP from Hipparcos">
                      CNS5's color from Hipparcos V and I. It isn't BP − RP: it spans about a third
                      of BP − RP's range.
                    </Hint>
                  </>
                }
              >
                <QuantityValue q={ph.g_rp_from_hip} />
              </Fact>
            </>
          ) : (
            <>
              <Fact label="Gaia G">
                <QuantityValue q={ph.g_mag} />
              </Fact>
              <Fact label="BP − RP">
                <QuantityValue q={ph.bp_rp} />
              </Fact>
            </>
          )}
          <Fact
            label={
              <>
                Absolute G
                <Hint label="About absolute G">
                  Derived by the API: G + 5 log₁₀(parallax / mas) − 10
                  {fromHip ? ", from the G from Hipparcos" : ""}, with no extinction correction.
                </Hint>
              </>
            }
          >
            <QuantityValue q={fromHip ? ph.absolute_g_mag_from_hip : ph.absolute_g_mag} />
          </Fact>
          <Fact label="Planets">
            <span className="font-mono">{star.planet_count}</span>
          </Fact>
          <Fact label="From">
            <SourceLabel source={star.source} catalogs={catalogs} />
          </Fact>
        </dl>
        {fromHip ? (
          <p className="text-xs text-muted-foreground">
            No Gaia G: the star is too bright for Gaia. Its G and color are CNS5's estimates from
            Hipparcos photometry, and the map draws it by them.
          </p>
        ) : (
          ph.g_mag === null && (
            <p className="text-xs text-muted-foreground">
              No Gaia G: the star is too bright for Gaia, or Gaia didn't measure it. It's drawn dim,
              at the smallest size.
            </p>
          )
        )}
      </div>

      <div className="flex flex-col gap-4 lg:col-start-1 lg:row-start-2">
        {object && (
          <div className="flex flex-wrap gap-2">
            <LookupLink id={object.id} />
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

        <MeasurePanel
          star={star}
          measuring={measuring}
          measurement={measurement}
          onMeasure={onMeasure}
        />
      </div>
    </div>
  );
}

/**
 * A value the API estimates or derives, rounded to its uncertainty, since its further digits
 * mean nothing; the value as computed shows on hover.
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

/** Where an estimated G or BP − RP comes from, wherever one is shown. */
const ESTIMATE_SOURCE =
  "Estimated by the API from Hipparcos's Hp magnitude and colors, by Gaia EDR3's published relations between the two catalogs (Riello et al. 2021, A&A 649, A3). Not a Gaia measurement.";

/** A bright star's key values, for the panel. */
export function brightFacts(luminary: Luminary): PanelFact[] {
  const { star } = luminary;
  const estimate = star.photometry.gaia_estimate;
  return [
    {
      label: "From the Sun",
      value: <DerivedValue q={star.distance_from_sun} />,
      source: "Derived by the API from Hipparcos's parallax: 1000 / parallax.",
    },
    {
      label: "Hp",
      value: <QuantityValue q={star.photometry.hp_mag} />,
      source: "Hipparcos's own magnitude, as published.",
    },
    {
      label: "G, estimated",
      value: <DerivedValue q={estimate?.g_mag} />,
      source: ESTIMATE_SOURCE,
    },
    {
      label: "Absolute G, estimated",
      value: <DerivedValue q={estimate?.absolute_g_mag} />,
      source:
        "Derived by the API: the estimated G + 5 log₁₀(parallax / mas) − 10, from Hipparcos's parallax. The map draws the star by it.",
    },
  ];
}

/**
 * The card of one of the sky's brightest stars (bright.ts), drawn from Hipparcos: its
 * Hipparcos values as published, and the estimates the map draws it by.
 */
export function BrightStarDetails({
  luminary,
  catalogs,
  onClose,
}: {
  luminary: Luminary;
  catalogs: CatalogInfo[];
  onClose: () => void;
}) {
  const { star } = luminary;
  const { object, photometry: ph } = star;
  const estimate = ph.gaia_estimate;
  return (
    <div className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Eyebrow>Picked star · from Hipparcos</Eyebrow>
          <h3 className="text-xl font-medium wrap-break-word">
            {object ? <ObjectLink object={object} /> : luminary.label}
          </h3>
          {object && (
            <span className="font-mono text-xs text-muted-foreground">HIP {star.hip}</span>
          )}
          {object ? (
            <TypeBadge type={object.object_type} className="self-start" />
          ) : (
            <p className="text-xs text-muted-foreground">
              No Arcosmos object is linked to this catalog row yet.
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Clear the pick" onClick={onClose}>
          <XIcon />
        </Button>
      </div>

      <div className={FACTS_PLACE}>
        <dl className={FACTS}>
          <Fact
            label={
              <>
                From the Sun
                <Hint label="About this distance">
                  Derived by the API from Hipparcos&rsquo;s parallax: 1000 / parallax. The map
                  places the star there.
                </Hint>
              </>
            }
          >
            <DerivedValue q={star.distance_from_sun} />
          </Fact>
          <Fact label="Parallax">
            <QuantityValue q={star.parallax} />
          </Fact>
          <Fact label="Position (ICRS)">
            <Position position={star.position} />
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
                BP − RP, estimated
                <Hint label="About the estimated BP − RP">
                  {ESTIMATE_SOURCE} From V − I; its uncertainty is the relation&rsquo;s scatter. The
                  map colors the star by it.
                </Hint>
              </>
            }
          >
            <DerivedValue q={estimate?.bp_rp} />
          </Fact>
          <Fact
            label={
              <>
                Absolute G, estimated
                <Hint label="About the estimated absolute G">
                  Derived by the API: the estimated G + 5 log₁₀(parallax / mas) − 10, with no
                  extinction correction. The map draws the star by it.
                </Hint>
              </>
            }
          >
            <DerivedValue q={estimate?.absolute_g_mag} />
          </Fact>
          <Fact label="From">
            <SourceLabel source={star.source} catalogs={catalogs} />
          </Fact>
        </dl>
        <p className="text-xs text-muted-foreground">
          One of the sky&rsquo;s brightest stars, to Hp 3. They saturate Gaia&rsquo;s detectors, and
          Gaia lacks nearly all those brighter than Hp 2 and many of the rest. So the map draws
          every one from Hipparcos, at its position (J1991.25) and parallax, by what Gaia would have
          measured as estimated from its photometry, and leaves out any copy Gaia has of it. Nothing
          corrects for dust, which dims and reddens the farther of them.
        </p>
      </div>

      {object && (
        <div className="flex flex-wrap gap-2 lg:col-start-1 lg:row-start-2">
          <LookupLink id={object.id} />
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

/** To the object lookup app, which has every value the API gives for it. */
export function LookupLink({ id }: { id: string }) {
  return (
    <Button asChild variant="outline" size="sm">
      <Link {...objectLink(idPath({ id }))}>
        Every value
        <ArrowRightIcon data-icon="inline-end" />
      </Link>
    </Button>
  );
}

function MeasurePanel({
  star,
  measuring,
  measurement,
  onMeasure,
}: {
  star: NearbyStar;
  measuring: boolean;
  measurement: Measurement | null;
  onMeasure: (on: boolean) => void;
}) {
  if (!star.object) {
    return (
      <p className="text-xs text-muted-foreground">
        Distances between two stars come from GET /objects/{"{a}"}/distance/{"{b}"}, which needs an
        object for each, so this one can't be measured from.
      </p>
    );
  }
  if (!measuring) {
    return (
      <Button variant="secondary" size="sm" className="self-start" onClick={() => onMeasure(true)}>
        <RulerIcon data-icon="inline-start" />
        Measure to another star
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-background/40 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm">
          {measurement
            ? `From ${starName(star)} to ${starName(measurement.to)}`
            : "Now pick another star, on the map or in the table."}
        </p>
        <Button variant="ghost" size="xs" onClick={() => onMeasure(false)}>
          Done
        </Button>
      </div>
      {measurement?.status === "pending" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircleIcon className="size-4 animate-spin" />
          Asking the API…
        </p>
      )}
      {measurement?.status === "error" && (
        <p className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
          {measurement.message}
        </p>
      )}
      {measurement?.status === "done" && (
        <div className="flex flex-col gap-1">
          <QuantityValue q={measurement.body.data.distance} className="text-base" />
          <p className="text-xs text-muted-foreground">
            A straight line between the two stars, each placed at 1000 / parallax. The uncertainty
            comes from both parallax errors.
          </p>
        </div>
      )}
    </div>
  );
}
