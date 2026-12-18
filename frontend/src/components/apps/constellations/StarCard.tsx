import { Link } from "@tanstack/react-router";
import { FileTextIcon } from "lucide-react";
import { formatDec, formatRa } from "#/components/apps/format";
import { keyFacts } from "#/components/apps/lookup/facts";
import { derivedDistanceNote } from "#/components/apps/lookup/summary";
import { distanceFigure, distanceFromSun } from "#/components/apps/pick/starInfo";
import { KindLine } from "#/components/apps/pick/StarPick";
import { kindOf } from "#/components/apps/pick/values";
import { starRadius as radiusOf, type StarKind } from "#/components/apps/sizes/radius";
import {
  BesideIcon,
  PickSection,
  Tile,
  Tiles,
  type CardStatus,
} from "#/components/apps/viewport/card";
import { Facts, FINE_PRINT, type Fact } from "#/components/apps/viewport/overlay";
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

/**
 * The picked star, as a section of the card: its name, type and position at once, from the
 * constellation's own call, then its key facts as its record arrives.
 */
export function StarCard({
  figure,
  spec,
  label,
  entry,
  record,
  onClear,
}: {
  figure: Figure;
  spec: FigureStar;
  /** The name drawn beside it on the chart. */
  label: string;
  entry: ResolvedEntry;
  record: StarRecord | undefined;
  onClear: () => void;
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
  const derived = found?.data.derived.find((d) => d.quantity === "distance");
  const distance = distanceFigure({
    distance: distanceFromSun(
      derived,
      (found && derivedDistanceNote(derived, found.metadata.catalogs)) ?? "",
    ),
  });
  const hasRadius = found ? radiusOf(found.data, KIND) !== null : false;

  const status: CardStatus | null =
    !record || record.status === "pending"
      ? { text: "Looking it up", tone: "busy" }
      : record.status === "error"
        ? {
            text: "The API couldn't be reached for this star's record. Pick it again to retry.",
            tone: "error",
          }
        : body && "error" in body
          ? { text: body.error.message, tone: "error" }
          : null;

  return (
    <PickSection
      label={`Picked star in ${figure.name}`}
      pickKey={spec.id}
      onClear={onClear}
      title={label}
      kind={
        <KindLine
          kind={kindOf(object.object_type)}
          designation={label !== designation ? designation : null}
        />
      }
      figure={distance}
      status={status}
    >
      <Tiles label="What to do with this star">
        {hasRadius && (
          <Tile kind="main" asChild>
            <Link
              to="/apps/sizes"
              search={{ a: "Sun", b: object.id }}
              title="Compare its size with the Sun's"
            >
              <BesideIcon />
              Beside the Sun
            </Link>
          </Tile>
        )}
        <Tile asChild>
          <Link {...objectLink(idPath(object))} title="Every value the API gives for it">
            <FileTextIcon />
            Full page
          </Link>
        </Tile>
      </Tiles>
      <Facts facts={facts} columns={2} />
      <p className={FINE_PRINT}>
        {position
          ? `${formatRa(position.ra)} ${formatDec(position.dec)}${position.epoch !== null ? ` (J${position.epoch})` : ""}`
          : "No position published"}
        {found && facts.length === 1 && ". No hosted catalog publishes more than that yet"}
      </p>
    </PickSection>
  );
}
