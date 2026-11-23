import { Link } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import {
  ArrowDownIcon,
  ArrowRightIcon,
  CircleAlertIcon,
  CrosshairIcon,
  LoaderCircleIcon,
  RulerIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { formatDec, formatRa } from "#/components/apps/format";
import { Hint, ObjectLink, SourceLabel, TypeBadge } from "#/components/apps/parts";
import { Eyebrow as OverlayEyebrow, Facts, OverlayCard } from "#/components/apps/viewport/overlay";
import { Button } from "#/components/ui/button";
import { designation, parallaxIsPoor, starName } from "./stars";
import type { DistanceBody, NearbyCenter, NearbyStar } from "./types";
import { QuantityValue } from "./values";

/** A distance being measured from the picked star to another, by GET /objects/{a}/distance/{b}. */
export type Measurement =
  | { to: NearbyStar; status: "pending" }
  | { to: NearbyStar; status: "done"; body: DistanceBody }
  | { to: NearbyStar; status: "error"; message: string };

/** The search the map came from, so links can center it elsewhere and keep the rest. */
export interface MapSearch {
  radius: string | undefined;
  planets: boolean | undefined;
}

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

function Position({ position }: { position: NearbyStar["position"] }) {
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

/** The map's center, shown until a star is picked. */
export function CenterDetails({
  center,
  catalogs,
}: {
  center: NearbyCenter;
  catalogs: CatalogInfo[];
}) {
  return (
    <div className={CARD}>
      <div className="flex flex-col gap-1.5">
        <Eyebrow>The map's center</Eyebrow>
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
          Pick a star on the map or in the table to see its values, center the map on it, or measure
          the distance to another star.
        </p>
      </div>
    </div>
  );
}

/** A picked star: what the API gives for it, links, and measuring to another star. */
export function StarDetails({
  star,
  explored = false,
  center,
  catalogs,
  search,
  measuring,
  measurement,
  onMeasure,
  onClose,
}: {
  star: NearbyStar;
  /**
   * Loaded around where the camera settled rather than by the search: its `distance` is from
   * that point, not from the center, so only the distance from the Sun is shown.
   */
  explored?: boolean;
  center: NearbyCenter;
  catalogs: CatalogInfo[];
  search: MapSearch;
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
          {!explored && (
            <Fact label={`From ${center.object.canonical_name}`}>
              <QuantityValue q={star.distance} />
            </Fact>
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
              No Gaia G: the star is too bright for Gaia, or Gaia didn't measure it. It's drawn as
              an open circle.
            </p>
          )
        )}
      </div>

      <div className="flex flex-col gap-4 lg:col-start-1 lg:row-start-2">
        {object && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link
                to="/apps/neighborhood"
                search={{ q: object.id, radius: search.radius, planets: search.planets }}
              >
                <CrosshairIcon data-icon="inline-start" />
                Center here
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
 * The picked star over the bottom of the map: its name, distances and a measurement. The
 * card under the map has every value; while the map fills the screen, this is all there is.
 */
export function PickSummary({
  star,
  explored = false,
  center,
  measuring,
  measurement,
  onMeasure,
  onClose,
  fullscreen,
}: {
  star: NearbyStar;
  /** Loaded around where the camera settled: no distance from the center (StarDetails). */
  explored?: boolean;
  center: NearbyCenter;
  measuring: boolean;
  measurement: Measurement | null;
  onMeasure: (on: boolean) => void;
  onClose: () => void;
  fullscreen: boolean;
}) {
  return (
    <OverlayCard className="max-h-full w-[min(24rem,100%)] overflow-y-auto sm:gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <OverlayEyebrow>Picked star</OverlayEyebrow>
          <p className="font-medium wrap-break-word">{starName(star)}</p>
        </div>
        <Button variant="ghost" size="icon-xs" aria-label="Clear the pick" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <Facts
        columns={2}
        facts={[
          ...(explored
            ? []
            : [
                {
                  label: `From ${center.object.canonical_name}`,
                  value: <QuantityValue q={star.distance} />,
                },
              ]),
          { label: "From the Sun", value: <QuantityValue q={star.distance_from_sun} /> },
          star.photometry.absolute_g_mag === null && star.photometry.absolute_g_mag_from_hip
            ? {
                label: "Absolute G (Hipparcos)",
                value: <QuantityValue q={star.photometry.absolute_g_mag_from_hip} />,
              }
            : {
                label: "Absolute G",
                value: <QuantityValue q={star.photometry.absolute_g_mag} />,
              },
          { label: "Planets", value: star.planet_count },
        ]}
      />
      {star.object && (
        <div className="flex flex-col gap-2 border-t border-border/60 pt-2.5 sm:pt-3">
          {measuring ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm">
                  {measurement
                    ? `To ${starName(measurement.to)}`
                    : "Pick another star to measure to."}
                </p>
                <Button variant="ghost" size="xs" onClick={() => onMeasure(false)}>
                  Done
                </Button>
              </div>
              {measurement?.status === "pending" && (
                <LoaderCircleIcon className="size-4 animate-spin text-muted-foreground" />
              )}
              {measurement?.status === "error" && (
                <p className="text-sm text-destructive">{measurement.message}</p>
              )}
              {measurement?.status === "done" && (
                <QuantityValue q={measurement.body.data.distance} className="text-xs sm:text-sm" />
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="xs" onClick={() => onMeasure(true)}>
                <RulerIcon data-icon="inline-start" />
                Measure to another star
              </Button>
              {!fullscreen && <AllValuesLink />}
            </div>
          )}
        </div>
      )}
      {!star.object && !fullscreen && <AllValuesLink />}
    </OverlayCard>
  );
}

/** Down to the card under the map, which has every value of the picked star. */
function AllValuesLink() {
  return (
    <Button asChild variant="ghost" size="xs" className="self-start text-nebula-soft">
      <a href="#star-details">
        All its values
        <ArrowDownIcon data-icon="inline-end" />
      </a>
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
