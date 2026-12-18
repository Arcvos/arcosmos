// A picked star in the inspector (the Viewport's `bottom`): what to be careful of, the values
// the panel's key facts leave out, and where to go next. The key facts themselves are the
// panel header's (GaiaView), so nothing here repeats them.
import { Link } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import {
  ArrowRightIcon,
  InfoIcon,
  LoaderCircleIcon,
  RulerIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { cn } from "cn";
import { formatDec, formatRa, roundToUncertainty } from "#/components/apps/format";
import { derivedDistanceNote, distanceSource } from "#/components/apps/lookup/summary";
import { SourceLabel } from "#/components/apps/parts";
import { Facts, OverlayCard, type Fact } from "#/components/apps/viewport/overlay";
import { Button } from "#/components/ui/button";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import type { Luminary } from "./bright";
import { CloseUpButton } from "./CloseUp";
import { designation, parallaxIsPoor, starName } from "./stars";
import type { BrightStar, DistanceBody, NearbyCenter, NearbyStar } from "./types";
import { QuantityValue, type Quantity } from "./values";

/** A distance being measured from the picked star to another, by GET /objects/{a}/distance/{b}. */
export type Measurement =
  | { to: NearbyStar; status: "pending" }
  | { to: NearbyStar; status: "done"; body: DistanceBody }
  | { to: NearbyStar; status: "error"; message: string };

/** A line about the picked star: a caution about its values, or a plain note. */
export interface Caution {
  tone: "warn" | "info";
  text: React.ReactNode;
}

/** The picked star's cautions, first in its card: what may be off about its values. */
export function Cautions({ items }: { items: Caution[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((c, i) => (
        <li
          key={i}
          className={cn(
            "flex items-start gap-1.5 text-xs leading-relaxed",
            c.tone === "warn" ? "text-warm" : "text-muted-foreground",
          )}
        >
          {c.tone === "warn" ? (
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          ) : (
            <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
          )}
          <span>{c.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** A row of links and actions at the foot of a card. */
export function CardActions({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5 sm:pt-3">
      {children}
    </div>
  );
}

/** A position on the sky as the API gives it: degrees, then sexagesimal and its epoch. */
function positionFact(
  position: { ra: number; dec: number; epoch: number | null } | null,
  source: string,
): Fact {
  return {
    label: "Position (ICRS)",
    wide: true,
    value: position ? `${position.ra}°, ${position.dec}°` : "—",
    extra: position
      ? `${formatRa(position.ra)} ${formatDec(position.dec)}${position.epoch !== null ? ` · J${position.epoch}` : ""}`
      : undefined,
    source,
  };
}

/** Its parallax's error as a share of it, or null without one. */
function parallaxShare(p: Quantity | null | undefined) {
  if (!p?.uncertainty || p.value <= 0) return null;
  return p.uncertainty.value / p.value;
}

/** A share as a whole percentage. */
const percent = (share: number) => `${Math.round(share * 100)}%`;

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
      <span className="text-[11px] text-muted-foreground">± {rounded.error}</span>
    </span>
  );
}

/** Its other name, under the title, where the title is a name and it has a designation. */
export function ownSubtitle(star: NearbyStar) {
  const other = star.object ? designation(star.designations) : null;
  return other && other !== starName(star) ? other : undefined;
}

/** A picked star of the map's own (the nearby-stars catalogs'), in the inspector. */
export function OwnStarCard({
  star,
  catalogs,
  measuring,
  measurement,
  onMeasure,
}: {
  star: NearbyStar;
  catalogs: CatalogInfo[];
  measuring: boolean;
  measurement: Measurement | null;
  onMeasure: (on: boolean) => void;
}) {
  const { photometry: ph, object } = star;
  // No Gaia G, but CNS5's from Hipparcos: shown in Gaia's place, and named as such.
  const fromHip = ph.g_mag === null && ph.g_mag_from_hip !== null;
  const share = parallaxShare(star.parallax);
  const cautions: Caution[] = [];
  if (parallaxIsPoor(star)) {
    cautions.push({
      tone: "warn",
      text:
        share === null
          ? "Its parallax isn't positive, so 1000 / parallax, which places it, means nothing."
          : `Its parallax's error is ${percent(share)} of it, so 1000 / parallax, which places it, is biased and its distance is uncertain.`,
    });
  }
  if (fromHip) {
    cautions.push({
      tone: "warn",
      text: "Too bright for Gaia: its G and color are CNS5's estimates from Hipparcos photometry, not Gaia measurements, and the map draws it by them. Its color is G − RP, not BP − RP.",
    });
  } else if (ph.g_mag === null) {
    cautions.push({
      tone: "warn",
      text: "No G magnitude, from Gaia or Hipparcos, so the map can't draw it: only its ring shows.",
    });
  }
  if (!object) {
    cautions.push({
      tone: "info",
      text: "No Arcosmos object is linked to this catalog row yet, so it can't be looked up or measured to.",
    });
  }

  const facts: Fact[] = [
    {
      label: "Parallax",
      value: <QuantityValue q={star.parallax} />,
      source: "As its catalog publishes it.",
    },
    fromHip
      ? {
          label: "G − RP (Hipparcos)",
          value: <QuantityValue q={ph.g_rp_from_hip} />,
          source:
            "CNS5's color from Hipparcos V and I. Not BP − RP: it spans about a third of BP − RP's range.",
        }
      : {
          label: "BP − RP",
          value: <QuantityValue q={ph.bp_rp} />,
          source: "Gaia's, as its catalog publishes it. The map colors the star by it.",
        },
    positionFact(star.position, "As its catalog publishes it, with no proper motion applied."),
    {
      label: "Catalog",
      wide: true,
      value: <SourceLabel source={star.source} catalogs={catalogs} />,
    },
  ];

  return (
    <OverlayCard className="sm:gap-3">
      <Cautions items={cautions} />
      <Facts columns={2} facts={facts} />
      {object && (
        <CardActions>
          {measuring ? (
            <MeasureRow star={star} measurement={measurement} onDone={() => onMeasure(false)} />
          ) : (
            <>
              <CloseUpButton id={object.id} />
              <Button variant="secondary" size="xs" onClick={() => onMeasure(true)}>
                <RulerIcon data-icon="inline-start" />
                Measure to another star
              </Button>
              <LookupLink id={object.id} />
              {star.planet_count > 0 && (
                <Button asChild variant="ghost" size="xs" className="text-nebula-soft">
                  <Link to="/apps/system" search={{ q: object.id }}>
                    Its planets
                    <ArrowRightIcon data-icon="inline-end" />
                  </Link>
                </Button>
              )}
            </>
          )}
        </CardActions>
      )}
    </OverlayCard>
  );
}

/** Measuring from the picked star to the next one picked. */
function MeasureRow({
  star,
  measurement,
  onDone,
}: {
  star: NearbyStar;
  measurement: Measurement | null;
  onDone: () => void;
}) {
  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm">
          {measurement
            ? `From ${starName(star)} to ${starName(measurement.to)}`
            : "Pick another star of the map's own to measure to."}
        </p>
        <Button variant="ghost" size="xs" onClick={onDone}>
          Done
        </Button>
      </div>
      {measurement?.status === "pending" && (
        <LoaderCircleIcon className="size-4 animate-spin text-muted-foreground" />
      )}
      {measurement?.status === "error" && (
        <p className="text-xs text-destructive">{measurement.message}</p>
      )}
      {measurement?.status === "done" && (
        <>
          <DerivedValue q={measurement.body.data.distance} />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            A straight line between the two, each placed at 1000 / parallax. The uncertainty comes
            from both parallaxes&rsquo; errors.
          </p>
        </>
      )}
    </div>
  );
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

/** A bright star's key values, for the panel. */
export function brightFacts(luminary: Luminary, catalogs: CatalogInfo[]): Fact[] {
  const { star } = luminary;
  const estimate = star.photometry.gaia_estimate;
  return [
    {
      label: "From the Sun",
      value: <DerivedValue q={star.distance_from_sun} />,
      source: brightDistanceSource(star, catalogs),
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
        "Derived by the API: the estimated G less the distance modulus at its distance from the Sun, with no extinction correction. The map draws the star by it.",
    },
  ];
}

/**
 * One of the sky's brightest stars (bright.ts), drawn from Hipparcos, in the inspector: why
 * it isn't Gaia's, its Hipparcos values as published, and the estimates the map draws it by.
 */
export function BrightStarCard({
  luminary,
  catalogs,
}: {
  luminary: Luminary;
  catalogs: CatalogInfo[];
}) {
  const { star } = luminary;
  const { object, photometry: ph } = star;
  const estimate = ph.gaia_estimate;
  const distance = star.distance_from_sun;
  const share = distance?.uncertainty ? distance.uncertainty.value / distance.value : null;
  const cautions: Caution[] = [
    {
      tone: "warn",
      text: "Drawn from Hipparcos, not Gaia: stars this bright saturate Gaia's detectors. Its G and color are estimates from Hipparcos photometry, and Gaia's own copy of it is hidden.",
    },
  ];
  if (share !== null && share > 0.1) {
    cautions.push({
      tone: "warn",
      text: `Its distance is uncertain by ${percent(share)}.`,
    });
  }
  if (distance && placedOtherwise(star)) {
    cautions.push({
      tone: "info",
      text: `Placed by ${distanceSource(distance.inputs[0], catalogs)}, the distance its own page gives, not by Hipparcos's parallax below.`,
    });
  }
  cautions.push({
    tone: "info",
    text: "Nothing corrects for dust, which dims and reddens the farther of the brightest stars.",
  });

  const facts: Fact[] = [
    {
      label: "Hipparcos parallax",
      value: <QuantityValue q={star.parallax} />,
      source: "Hipparcos's (the 2007 new reduction), as published.",
    },
    {
      label: "BP − RP, estimated",
      value: <DerivedValue q={estimate?.bp_rp} />,
      source: `${ESTIMATE_SOURCE} From V − I; its uncertainty is the relation's scatter. The map colors the star by it.`,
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
    positionFact(star.position, "Hipparcos's, at its epoch, with no proper motion applied."),
    {
      label: "Catalog",
      wide: true,
      value: <SourceLabel source={star.source} catalogs={catalogs} />,
    },
  ];

  return (
    <OverlayCard className="sm:gap-3">
      <Cautions items={cautions} />
      <Facts columns={2} facts={facts} />
      {object && (
        <CardActions>
          <CloseUpButton id={object.id} />
          <LookupLink id={object.id} />
          <Button asChild variant="ghost" size="xs" className="text-nebula-soft">
            <Link to="/apps/sizes" search={{ a: "Sun", b: object.id }}>
              Its size beside the Sun
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
        </CardActions>
      )}
    </OverlayCard>
  );
}

/** A star searched for that the map doesn't draw as its own, in the inspector. */
export function FoundStarCard({
  center,
  catalogs,
}: {
  center: NearbyCenter;
  catalogs: CatalogInfo[];
}) {
  return (
    <OverlayCard className="sm:gap-3">
      <Facts
        columns={2}
        facts={[
          positionFact(center.position, "As its catalog publishes it."),
          {
            label: "Catalog",
            wide: true,
            value: <SourceLabel source={center.source} catalogs={catalogs} />,
          },
        ]}
      />
      <CardActions>
        <CloseUpButton id={center.object.id} />
        <LookupLink id={center.object.id} />
      </CardActions>
    </OverlayCard>
  );
}

/** To the object's own page, which has every value the API gives for it. */
export function LookupLink({ id }: { id: string }) {
  return (
    <Button asChild variant="outline" size="xs">
      <Link {...objectLink(idPath({ id }))}>
        Every value
        <ArrowRightIcon data-icon="inline-end" />
      </Link>
    </Button>
  );
}
