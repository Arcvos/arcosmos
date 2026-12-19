// A picked star as a section of an app's card: its name and distance, what can be done with it,
// and its values in tabs. What it says is a StarInfo's, whatever catalog the star is from.
import { Link } from "@tanstack/react-router";
import { FileTextIcon, OrbitIcon } from "lucide-react";
import { counted } from "#/components/apps/head-text";
import { BesideIcon, PickSection, Tile, Tiles, ValueTabs } from "#/components/apps/viewport/card";
import type { Fact } from "#/components/apps/viewport/overlay";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { MeasureBox, type Measuring } from "./MeasureBox";
import { distanceFigure, keyFacts, type StarInfo } from "./starInfo";
import type { BesideSun } from "./starObject";

/** What a star is, with its other designation after it: "Star · GJ 551". */
export function KindLine({
  kind,
  designation,
  children,
}: {
  kind: string;
  designation: string | null;
  /** Between the two: that the kind is an estimate. */
  children?: React.ReactNode;
}) {
  // A Gaia designation is too long to share the line.
  const long = designation !== null && designation.length > 14;
  return (
    <>
      {kind}
      {children}
      {designation && (
        <span className={long ? "block max-md:hidden" : "max-md:hidden"}>
          {long ? "" : " · "}
          <span className="whitespace-nowrap">{designation}</span>
        </span>
      )}
    </>
  );
}

/**
 * Holds the place of "Beside the Sun" until it's known whether the star has a radius, so that
 * the buttons beside it don't move under the pointer.
 */
export function BesideSunPending() {
  return (
    <Tile disabled title="Looking up its size">
      <BesideIcon />
      Beside the Sun
    </Tile>
  );
}

/** Where every star's card can lead: its planets, its size beside the Sun's, its own page. */
export function StarPick({
  star,
  besideSun = null,
  actions,
  measuring,
  facts = [],
  onClear,
}: {
  star: StarInfo;
  /** For an app that offers its size beside the Sun's: whether it has one (besideSunOf). */
  besideSun?: BesideSun;
  /** The app's own Tiles, before those every star gets. */
  actions?: React.ReactNode;
  /** For an app that measures between stars, whose button is one of its own. */
  measuring?: Measuring;
  /** The app's own values, after the star's: its distance from the map's center. */
  facts?: Fact[];
  onClear: () => void;
}) {
  const id = star.objectId;
  return (
    <PickSection
      label="Picked star"
      pickKey={star.key}
      onClear={onClear}
      title={star.title}
      kind={<KindLine kind={star.kind} designation={star.designation} />}
      figure={distanceFigure(star)}
      status={star.status}
    >
      <Tiles label="What to do with this star">
        {actions}
        {id && star.planets > 0 && (
          <Tile asChild>
            <Link to="/apps/system" search={{ q: id }}>
              <OrbitIcon />
              {counted(star.planets, "planet")}
            </Link>
          </Tile>
        )}
        {besideSun === "pending" && <BesideSunPending />}
        {id && besideSun !== null && besideSun !== "pending" && (
          <Tile asChild>
            <Link
              to="/apps/sizes"
              search={{ a: "Sun", b: id }}
              title="Compare its size with the Sun's"
            >
              <BesideIcon />
              Beside the Sun
            </Link>
          </Tile>
        )}
        {id && (
          <Tile asChild>
            <Link {...objectLink(idPath({ id }))} title="Every value the API gives for it">
              <FileTextIcon />
              Full page
            </Link>
          </Tile>
        )}
      </Tiles>
      {measuring?.on ? (
        <MeasureBox from={star.title} measuring={measuring} />
      ) : (
        <ValueTabs
          key={star.key}
          label="About this star"
          facts={[...keyFacts(star), ...facts]}
          values={star.values}
          notes={star.notes}
        />
      )}
    </PickSection>
  );
}
