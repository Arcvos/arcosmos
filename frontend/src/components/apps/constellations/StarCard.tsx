import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import { formatDec, formatRa } from "#/components/apps/format";
import { keyFacts } from "#/components/apps/lookup/facts";
import { TypeBadge } from "#/components/apps/parts";
import { starRadius as radiusOf, type StarKind } from "#/components/apps/sizes/radius";
import { Eyebrow, Facts, OverlayCard, type Fact } from "#/components/apps/viewport/overlay";
import { Button } from "#/components/ui/button";
import type { constellationStar } from "#/server/constellations";
import type { ResolvedEntry } from "./data";
import { MAGNITUDES_RETRIEVED, type Figure, type FigureStar } from "./figures";
import { designationLabel } from "./names";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";

type StarBody = Awaited<ReturnType<typeof constellationStar>>;

/** A picked star's record, GET /objects/{id}, as it loads. */
export type StarRecord =
  | { status: "pending" }
  | { status: "done"; body: StarBody }
  | { status: "error" };

/** No figure has a white dwarf among its stars: none is bright enough for the naked eye. */
const KIND: StarKind = { sun: false, whiteDwarf: false };

const LINK =
  "inline-flex items-center gap-1 text-xs font-medium text-nebula-soft underline-offset-3 hover:text-foreground hover:underline [&_svg]:size-3";

/**
 * The picked star, in the inspector: its name, type and position at once, from the
 * constellation's own call, then its key facts as its record arrives.
 */
export function StarCard({
  figure,
  spec,
  label,
  entry,
  record,
  onClose,
}: {
  figure: Figure;
  spec: FigureStar;
  /** The name drawn beside it on the chart. */
  label: string;
  entry: ResolvedEntry;
  record: StarRecord | undefined;
  onClose: () => void;
}) {
  const designation = designationLabel(spec.id);
  const { object, position } = entry;
  const body = record?.status === "done" ? record.body : null;
  const found = body && "data" in body ? body : null;

  const magnitude: Fact = {
    label: `Magnitude (${spec.band})`,
    value: spec.mag,
    source: `SIMBAD's apparent ${spec.band} magnitude, read ${MAGNITUDES_RETRIEVED}. The API doesn't hold it yet, so it comes with the figure, and sizes the star on the chart.`,
  };
  const facts: Fact[] = [
    magnitude,
    ...(found ? keyFacts(found.data, found.metadata.catalogs, KIND).slice(0, 3) : []),
  ];
  const hasRadius = found ? radiusOf(found.data, KIND) !== null : false;

  return (
    <OverlayCard aria-live="polite">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <Eyebrow>Star in {figure.name}</Eyebrow>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="font-display text-lg leading-tight font-black font-stretch-125% wrap-break-word">
              {label}
            </h2>
            <TypeBadge type={object.object_type} />
          </div>
          <div className="font-mono text-xs text-muted-foreground tabular-nums">
            {label !== designation && <>{designation} · </>}
            {position
              ? `${formatRa(position.ra)} ${formatDec(position.dec)}`
              : "No position published"}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Let go of the star"
          title="Close (Esc)"
          onClick={onClose}
          className="-mt-1 -mr-1 shrink-0 text-muted-foreground"
        >
          <XIcon />
        </Button>
      </div>

      <Facts facts={facts} columns={2} />

      {(!record || record.status === "pending") && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <LoaderCircleIcon className="size-3.5 animate-spin" />
          Looking it up
        </p>
      )}
      {record?.status === "error" && (
        <p className="text-xs text-destructive">
          The API couldn't be reached for this star's record. Pick it again to retry.
        </p>
      )}
      {body && "error" in body && <p className="text-xs text-destructive">{body.error.message}</p>}
      {found && facts.length === 1 && (
        <p className="text-xs text-muted-foreground">
          No hosted catalog publishes more than its position yet.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <Link {...objectLink(idPath(object))} className={LINK}>
          Everything about it
          <ArrowRightIcon />
        </Link>
        {hasRadius && (
          <Link to="/apps/sizes" search={{ a: "Sun", b: object.id }} className={LINK}>
            Compare its size with the Sun
            <ArrowRightIcon />
          </Link>
        )}
      </div>
    </OverlayCard>
  );
}
