// The picked star's card: its portrait large across the top, then its name, its distance and
// what can be done with it as buttons, then its values and notes in tabs. On a phone, a sheet
// across the bottom with the portrait as a thumbnail, so the star stays in view above it.
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { FileTextIcon, OrbitIcon, RulerIcon, TelescopeIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { counted, withoutArticle } from "#/components/apps/head-text";
import { aliasesOf, type Identifier } from "#/components/apps/pick/aliases";
import { MeasureBox, type Measuring } from "#/components/apps/pick/MeasureBox";
import {
  distanceFigure,
  estimateNote,
  estimateValue,
  keyFacts,
  type StarInfo,
} from "#/components/apps/pick/starInfo";
import { BesideSunPending, KindLine } from "#/components/apps/pick/StarPick";
import { PortraitCanvas } from "#/components/apps/portrait/ObjectPortrait";
import { EstimateBadge } from "#/components/apps/portrait/EstimateBadge";
import type { Estimate } from "#/components/apps/portrait/estimate";
import type { Portrait } from "#/components/apps/portrait/portrait";
import {
  BesideIcon,
  CARD,
  CardHeading,
  CardScroll,
  Tile,
  Tiles,
  ValueTabs,
  type FullValue,
} from "#/components/apps/viewport/card";
import { FADE_TO_GLASS, FOCUS, ROUND_BUTTON } from "#/components/ui/looks";
import { useViewport, ViewportScope } from "#/components/apps/viewport/Viewport";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { BesideSunDialog } from "./BesideSun";
import { CloseUpDialog, type CloseUp } from "./CloseUp";
import { heroInsets } from "./hero";
import type { Rgb } from "#/components/apps/nearby/stars";

export function StarCard({
  star,
  closeUp,
  measuring,
  onClear,
}: {
  star: StarInfo;
  closeUp: CloseUp;
  measuring: Measuring;
  onClear: () => void;
}) {
  const { setCard, bare } = useViewport();
  const { answer, portrait, estimate } = closeUp;
  const identifiers = answer?.status === "found" ? answer.body.data.identifiers : null;
  return (
    <section
      // Measured by the Viewport, so the map keeps its names clear of the card.
      ref={setCard}
      aria-label="Picked star"
      className={CARD}
    >
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear the pick"
        title="Clear the pick (Esc)"
        className={cn(ROUND_BUTTON, "absolute top-2.5 right-2.5 z-10 bg-black/65")}
      >
        <XIcon />
      </button>
      <CardScroll>
        <div className="max-md:flex max-md:items-center max-md:gap-3.5 max-md:p-3 max-md:pr-14">
          {/* Gone while the interface is hidden, so it costs the map nothing. */}
          <Hero color={star.color} portrait={bare ? null : portrait} objectId={star.objectId} />
          <Heading star={star} portrait={portrait} estimate={estimate} />
        </div>
        <div className="flex flex-col gap-3.5 px-3 pb-3 md:gap-4 md:px-5 md:pt-4 md:pb-5">
          <Actions star={star} closeUp={closeUp} measuring={measuring} />
          {measuring.on ? (
            <MeasureBox from={star.title} measuring={measuring} />
          ) : (
            <Details key={star.key} star={star} estimate={estimate} identifiers={identifiers} />
          )}
        </div>
      </CardScroll>
    </section>
  );
}

/**
 * The star itself: its portrait, over the point of light in its own color that the map draws
 * it as, which stands in until the portrait is drawn, and for a star the API doesn't know.
 */
function Hero({
  color,
  portrait,
  objectId,
}: {
  color: Rgb;
  portrait: Portrait | null;
  objectId: string | null;
}) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    if (!box) return;
    const measure = () =>
      setSize((s) =>
        s?.width === box.clientWidth && s.height === box.clientHeight
          ? s
          : { width: box.clientWidth, height: box.clientHeight },
      );
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    return () => resize.disconnect();
  }, [box]);
  const scope = useMemo(
    () =>
      portrait && size
        ? {
            fullscreen: false,
            insets: heroInsets(portrait, size.width, size.height),
            toggleFullscreen: () => {},
            exitFullscreen: () => false,
          }
        : null,
    [portrait, size],
  );
  const rgb = color.join(" ");
  return (
    <div
      ref={setBox}
      // Shorter in a short window, so the card's key values still fit under it.
      className="relative size-24 shrink-0 overflow-hidden rounded-xl bg-black md:h-[clamp(5.5rem,calc(100dvh-36rem),11.75rem)] md:w-full md:rounded-none"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(circle at 50% 50%, #fff 0 3px, rgb(${rgb}) 8px, rgb(${rgb} / 0.35) 22px, rgb(${rgb} / 0.1) 52px, transparent 110px)`,
        }}
      />
      {portrait && scope && objectId && (
        <ViewportScope value={scope}>
          <PortraitCanvas key={objectId} portrait={portrait} objectId={objectId} small />
        </ViewportScope>
      )}
      {/* The star sinks into the card. */}
      <div
        aria-hidden="true"
        className={cn(
          FADE_TO_GLASS,
          "pointer-events-none absolute inset-x-0 bottom-0 h-2/5 max-md:hidden",
        )}
      />
    </div>
  );
}

/** Its name, what it is, how far it is, and how naming it is going. */
function Heading({
  star,
  portrait,
  estimate,
}: {
  star: StarInfo;
  portrait: Portrait | null;
  estimate: Estimate | null;
}) {
  const kind = portrait ? withoutArticle(portrait.title) : (estimate?.title ?? star.kind);
  return (
    <CardHeading
      as="h1"
      lead="Milky Way map: "
      title={star.title}
      kind={
        <KindLine kind={kind} designation={star.designation}>
          {estimate && (
            <>
              {" "}
              <EstimateBadge estimate={estimate} />
            </>
          )}
        </KindLine>
      }
      figure={distanceFigure(star)}
      status={star.status}
      className="md:px-5 md:pt-0.5"
    />
  );
}

/** What can be done with the star: see it up close or beside the Sun, measure, and where next. */
function Actions({
  star,
  closeUp,
  measuring,
}: {
  star: StarInfo;
  closeUp: CloseUp;
  measuring: Measuring;
}) {
  const id = star.objectId;
  if (!id) return null;
  const { besideSun } = closeUp;
  return (
    <Tiles label="What to do with this star">
      <CloseUpDialog closeUp={closeUp}>
        <Tile kind="main">
          <TelescopeIcon />
          Up close
        </Tile>
      </CloseUpDialog>
      {star.measurable && (
        <Tile
          kind={measuring.on ? "on" : "plain"}
          aria-pressed={measuring.on}
          title="Measure the distance to another star"
          onClick={() => measuring.set(!measuring.on)}
        >
          <RulerIcon />
          Measure
        </Tile>
      )}
      {star.planets > 0 && (
        <Tile asChild>
          <Link to="/apps/system" search={{ q: id }}>
            <OrbitIcon />
            {counted(star.planets, "planet")}
          </Link>
        </Tile>
      )}
      {besideSun === "pending" && <BesideSunPending />}
      {besideSun !== null && besideSun !== "pending" && (
        <BesideSunDialog star={besideSun} closeUp={closeUp}>
          <Tile title="Compare its size with the Sun's">
            <BesideIcon />
            Beside the Sun
          </Tile>
        </BesideSunDialog>
      )}
      <Tile asChild>
        <Link {...objectLink(idPath({ id }))} title="Every value the API gives for it">
          <FileTextIcon />
          Full page
        </Link>
      </Tile>
    </Tiles>
  );
}

/** Its values at a glance, all of them in full, and what to know of them. */
function Details({
  star,
  estimate,
  identifiers,
}: {
  star: StarInfo;
  estimate: Estimate | null;
  /** Its object's, once the API gives them. */
  identifiers: Identifier[] | null;
}) {
  return (
    <ValueTabs
      label="About this star"
      facts={keyFacts(star)}
      columns={3}
      values={[
        ...(estimate ? [estimateValue(estimate)] : []),
        ...namesOf(star, identifiers),
        ...star.values,
      ]}
      notes={estimate ? [estimateNote(estimate), ...star.notes] : star.notes}
    />
  );
}

/** Its aliases, with the way to all of them; until they load, its designation alone. */
function namesOf(star: StarInfo, identifiers: Identifier[] | null): FullValue[] {
  const { title, designation, listed, objectId } = star;
  const aliases = aliasesOf(identifiers ?? [], listed ? [title, listed] : [title]);
  if (!identifiers || !objectId || aliases.length === 0) {
    return designation && !listed ? [{ label: "Designation", value: designation }] : [];
  }
  return [
    {
      label: "Aliases",
      value: (
        <span className="flex flex-col gap-1">
          {aliases.map((alias) => (
            <span key={alias}>{alias}</span>
          ))}
        </span>
      ),
      extra: identifiers.length > aliases.length + 2 && (
        <Link
          {...objectLink(idPath({ id: objectId }))}
          className={cn(FOCUS, "rounded-sm underline underline-offset-4 hover:text-foreground")}
        >
          All {identifiers.length} on its page
        </Link>
      ),
    },
  ];
}
