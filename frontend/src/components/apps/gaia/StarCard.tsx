// The picked star's card: its portrait large across the top, then its name, its distance and
// what can be done with it as buttons, then its values and notes in tabs. On a phone, a sheet
// across the bottom with the portrait as a thumbnail, so the star stays in view above it.
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Tabs as TabsPrimitive } from "radix-ui";
import {
  FileTextIcon,
  InfoIcon,
  LoaderCircleIcon,
  OrbitIcon,
  RulerIcon,
  TelescopeIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { roundToUncertainty } from "#/components/apps/format";
import { counted } from "#/components/apps/head-text";
import { PortraitCanvas } from "#/components/apps/portrait/ObjectPortrait";
import { EstimateBadge } from "#/components/apps/portrait/EstimateBadge";
import type { Estimate } from "#/components/apps/portrait/estimate";
import type { Portrait } from "#/components/apps/portrait/portrait";
import { Sourced } from "#/components/apps/viewport/overlay";
import { useViewport, ViewportScope } from "#/components/apps/viewport/Viewport";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { aliasesOf, type Identifier } from "./aliases";
import { BesideSunDialog } from "./BesideSun";
import { CloseUpDialog, type CloseUp } from "./CloseUp";
import { heroInsets } from "./hero";
import type { Measurement } from "./StarDetails";
import {
  estimateNote,
  estimateValue,
  inLightYears,
  type FullValue,
  type KeyValue,
  type StarInfo,
  type StarNote,
} from "./starInfo";
import type { Rgb } from "./stars";
import { FOCUS, GLASS, PLAIN_BUTTON } from "./surface";

/** Measuring from the picked star to the next one picked. */
export interface Measuring {
  on: boolean;
  measurement: Measurement | null;
  /** The last star clicked is one it can't measure to. */
  missed: boolean;
  /** Starts measuring, or starts again; or stops. */
  set: (on: boolean) => void;
  /** Which stars can be measured to: "20 light-years". */
  within: string;
}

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
  const { setInspector, bare } = useViewport();
  const { answer, portrait, estimate } = closeUp;
  const identifiers = answer?.status === "found" ? answer.body.data.identifiers : null;
  return (
    <section
      // Measured by the Viewport, so the map keeps its names clear of the card.
      ref={setInspector}
      aria-label="Picked star"
      className={cn(
        GLASS,
        "pointer-events-auto flex min-h-0 flex-col overflow-hidden rounded-[18px]",
        "animate-in duration-300 fade-in-0 motion-reduce:animate-none",
        "max-md:absolute max-md:inset-x-2 max-md:bottom-2 max-md:max-h-[46%] max-md:slide-in-from-bottom-6",
        "md:relative md:slide-in-from-left-6",
      )}
    >
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear the pick"
        title="Clear the pick (Esc)"
        className={cn(
          FOCUS,
          "absolute top-2.5 right-2.5 z-10 flex size-10 items-center justify-center rounded-full bg-black/65 transition-colors hover:bg-white/20",
        )}
      >
        <XIcon className="size-5" />
      </button>
      <div className="min-h-0 overflow-y-auto [scrollbar-width:thin]">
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
      </div>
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
        className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-[rgb(10_11_16)] to-transparent max-md:hidden"
      />
    </div>
  );
}

/** A portrait's title as a label: "A red dwarf with flares" is "Red dwarf with flares". */
function withoutArticle(title: string) {
  const rest = title.replace(/^an? /i, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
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
  const { title, distance, status } = star;
  const kind = portrait ? withoutArticle(portrait.title) : (estimate?.title ?? star.kind);
  return (
    <div className="flex min-w-0 flex-col gap-1 md:px-5 md:pt-0.5">
      <h1
        className={cn(
          "font-display leading-tight font-black font-stretch-125% wrap-anywhere",
          // A bare Gaia designation is longer than any name.
          title.length > 18
            ? "text-[15px] md:text-xl"
            : title.length > 12
              ? "text-[17px] md:text-2xl lg:text-[27px]"
              : "text-xl md:text-[27px]",
        )}
      >
        <span className="sr-only">Gaia star map: </span>
        {title}
      </h1>
      <p className="text-sm leading-snug text-muted-foreground">
        {kind}
        {estimate && (
          <>
            {" "}
            <EstimateBadge estimate={estimate} />
          </>
        )}
        {star.designation && (
          // A Gaia designation is too long to share the line.
          <span className={cn("max-md:hidden", star.designation.length > 14 && "block")}>
            {star.designation.length > 14 ? "" : " · "}
            <span className="whitespace-nowrap">{star.designation}</span>
          </span>
        )}
      </p>
      {distance && (
        <p className="text-sm text-muted-foreground tabular-nums md:pt-1.5">
          <Sourced source={distance.source}>
            <span className="text-lg leading-tight font-semibold text-foreground md:text-xl">
              {distance.value}
            </span>{" "}
            <span className="font-medium text-foreground md:text-base">light-years away</span>
          </Sourced>
          {distance.error && (
            <span className="whitespace-nowrap max-md:hidden"> ± {distance.error} ly</span>
          )}
        </p>
      )}
      {status && (
        <p
          className={cn(
            "flex items-start gap-1.5 text-[13px] leading-snug",
            status.tone === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {status.tone === "busy" && (
            <LoaderCircleIcon className="mt-0.5 size-3.5 shrink-0 animate-spin" />
          )}
          {status.text}
        </p>
      )}
    </div>
  );
}

/** What each of the card's buttons looks like: an icon over its word. */
function tile(few: boolean, kind: "main" | "on" | "plain" = "plain") {
  return cn(
    FOCUS,
    "flex min-w-0 items-center justify-center rounded-xl border text-center text-[13px] leading-tight font-semibold transition-colors md:h-18 md:flex-col md:[@media(max-height:690px)]:h-15 md:gap-1.5 [&_svg]:size-5.5 [&_svg]:shrink-0",
    // On a phone, one or two lie across the sheet; more are as narrow as on a wider screen.
    few ? "max-md:h-12 max-md:gap-2.5 max-md:text-sm" : "max-md:h-15 max-md:flex-col max-md:gap-1",
    kind === "main" && "border-transparent bg-nebula hover:bg-[#6a3cf0]",
    kind === "on" && "border-nebula bg-nebula/30 hover:bg-nebula/40",
    kind === "plain" && "border-white/15 bg-white/7 hover:bg-white/14",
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
  const count = 2 + [star.measurable, star.planets > 0, star.besideSun].filter(Boolean).length;
  const few = count <= 2;
  return (
    <div
      role="group"
      aria-label="What to do with this star"
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <CloseUpDialog closeUp={closeUp}>
        <button type="button" className={tile(few, "main")}>
          <TelescopeIcon />
          Up close
        </button>
      </CloseUpDialog>
      {star.measurable && (
        <button
          type="button"
          aria-pressed={measuring.on}
          title="Measure the distance to another star"
          onClick={() => measuring.set(!measuring.on)}
          className={tile(few, measuring.on ? "on" : "plain")}
        >
          <RulerIcon />
          Measure
        </button>
      )}
      {star.planets > 0 && (
        <Link to="/apps/system" search={{ q: id }} className={tile(few)}>
          <OrbitIcon />
          {counted(star.planets, "planet")}
        </Link>
      )}
      {star.besideSun && (
        <BesideSunDialog closeUp={closeUp}>
          <button type="button" title="Compare its size with the Sun's" className={tile(few)}>
            <BesideIcon />
            Beside the Sun
          </button>
        </BesideSunDialog>
      )}
      <Link
        {...objectLink(idPath({ id }))}
        title="Every value the API gives for it"
        className={tile(few)}
      >
        <FileTextIcon />
        Full page
      </Link>
    </div>
  );
}

/** A small disk beside a large one, drawn as lucide's icons are. */
function BesideIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
      className="size-6"
    >
      <circle cx="15" cy="12" r="7" />
      <circle cx="3.5" cy="16.5" r="1.8" />
    </svg>
  );
}

/** Measuring from the picked star: what to click, then how far it is. */
function MeasureBox({ from, measuring }: { from: string; measuring: Measuring }) {
  const { measurement, missed, set, within } = measuring;
  const distance = measurement?.status === "done" ? measurement.body.data.distance : null;
  const ly = distance && inLightYears(distance);
  const pc = distance?.uncertainty
    ? roundToUncertainty(distance.value, distance.uncertainty.value)
    : null;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-nebula/60 bg-nebula/15 p-3.5 md:p-4">
      <div className="flex flex-col gap-1.5" aria-live="polite">
        {measurement === null ? (
          <>
            <p className="text-base font-semibold">
              <span className="pointer-coarse:hidden">Click</span>
              <span className="hidden pointer-coarse:inline">Tap</span> another star
            </p>
            <p className="text-[13px] leading-snug text-muted-foreground">
              {missed
                ? `That one is too far out to measure. Pick one within ${within} of the Sun, or the Sun itself.`
                : `Any star within ${within} of the Sun, or the Sun itself`}
            </p>
          </>
        ) : (
          <p className="text-[13px] font-medium text-muted-foreground">
            {from} to {measurement.to.name}
          </p>
        )}
        {measurement?.status === "pending" && (
          <p className="flex h-7 items-center gap-2 text-sm">
            <LoaderCircleIcon className="size-4 animate-spin" />
            Measuring
          </p>
        )}
        {measurement?.status === "error" && (
          <p className="text-sm text-destructive">{measurement.message}</p>
        )}
        {distance && ly && (
          <>
            <p className="text-xl leading-tight font-semibold tabular-nums">
              {ly.value}
              {ly.error && ` ± ${ly.error}`} <span className="text-base">light-years</span>
            </p>
            <p className="text-[13px] leading-snug text-muted-foreground">
              <Sourced
                source={`Each star is placed at 1000 / parallax, and the uncertainty comes from both parallaxes' errors. As computed: ${distance.value}${distance.uncertainty ? ` ± ${distance.uncertainty.value}` : ""} pc.`}
              >
                {pc ? `${pc.value} ± ${pc.error}` : distance.value} parsecs, in a straight line
              </Sourced>
            </p>
          </>
        )}
      </div>
      <div className="flex gap-2">
        {measurement && (
          <button type="button" onClick={() => set(true)} className={cn(PLAIN_BUTTON, "flex-1")}>
            Another star
          </button>
        )}
        <button type="button" onClick={() => set(false)} className={cn(PLAIN_BUTTON, "flex-1")}>
          {measurement ? "Done" : "Cancel"}
        </button>
      </div>
    </div>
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
  const { keyValues } = star;
  const values = [
    ...(estimate ? [estimateValue(estimate)] : []),
    ...namesOf(star, identifiers),
    ...star.values,
  ];
  const notes = estimate ? [estimateNote(estimate), ...star.notes] : star.notes;
  const tabs: { id: string; label: string }[] = [
    ...(keyValues.length > 0 ? [{ id: "key", label: "Key values" }] : []),
    { id: "all", label: "All values" },
    ...(notes.length > 0 ? [{ id: "notes", label: "Notes" }] : []),
  ];
  // The first, until one is chosen: a searched star has key values only once its row loads.
  const [chosen, setTab] = useState<string | null>(null);
  const tab = tabs.find((t) => t.id === chosen)?.id ?? tabs[0].id;
  return (
    <TabsPrimitive.Root
      value={tab}
      onValueChange={setTab}
      className="flex min-w-0 flex-col gap-3.5 md:gap-4"
    >
      {tabs.length > 1 && (
        <TabsPrimitive.List
          aria-label="About this star"
          className="flex gap-0.5 rounded-xl bg-white/7 p-[3px]"
        >
          {tabs.map((t) => (
            <TabsPrimitive.Trigger
              key={t.id}
              value={t.id}
              // Radix moves the focus here by script, which rings the tab as the Tab key would.
              // So the mouse changes the tab, and the focus stays on the map, its keys working.
              onMouseDown={(event) => {
                event.preventDefault();
                if (event.button === 0) setTab(t.id);
              }}
              className={cn(
                FOCUS,
                "flex h-9.5 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[9px] text-sm font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground data-[state=active]:bg-white/18 data-[state=active]:text-foreground",
              )}
            >
              {t.label}
              {t.id === "notes" && <NoteCount notes={notes} />}
            </TabsPrimitive.Trigger>
          ))}
        </TabsPrimitive.List>
      )}
      <TabsPrimitive.Content value="key" className="outline-none">
        <KeyValues values={keyValues} color={star.color} />
      </TabsPrimitive.Content>
      <TabsPrimitive.Content value="all" className="outline-none">
        <AllValues values={values} />
      </TabsPrimitive.Content>
      <TabsPrimitive.Content value="notes" className="outline-none">
        <Notes notes={notes} />
      </TabsPrimitive.Content>
    </TabsPrimitive.Root>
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

/** How many notes there are, in amber where one is a caution. */
function NoteCount({ notes }: { notes: StarNote[] }) {
  const warns = notes.some((n) => n.tone === "warn");
  return (
    <span
      className={cn(
        "flex size-4.5 items-center justify-center rounded-full text-[11px] leading-none font-bold tabular-nums",
        warns ? "bg-warm text-black" : "bg-white/20 text-foreground",
      )}
    >
      {notes.length}
    </span>
  );
}

function KeyValues({ values, color }: { values: KeyValue[]; color: Rgb }) {
  // One size for all, so they line up.
  const long = values.some((v) => v.value.length > 9);
  return (
    <dl className="grid grid-cols-3 gap-x-3 gap-y-3">
      {values.map((v) => (
        <div key={v.label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="truncate text-[13px] text-muted-foreground">{v.label}</dt>
          <dd className="flex min-w-0 flex-col gap-0.5 tabular-nums">
            <span className="flex items-center gap-2">
              {v.swatch && (
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: `rgb(${color.join(" ")})`,
                    boxShadow: `0 0 8px rgb(${color.join(" ")})`,
                  }}
                />
              )}
              <span
                className={cn(
                  "leading-snug font-semibold",
                  long ? "text-[15px]" : "text-base lg:text-[17px]",
                )}
              >
                <Sourced source={v.source}>{v.value}</Sourced>
              </span>
            </span>
            {v.error && <span className="text-[13px] text-muted-foreground">± {v.error}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Every value in full, as published. A derived one shows as computed on hover. */
function AllValues({ values }: { values: FullValue[] }) {
  return (
    <dl className="grid grid-cols-[5.75rem_minmax(0,1fr)] gap-x-3 gap-y-3">
      {values.map((v) => (
        <div key={v.label} className="contents">
          <dt className="pt-px text-[13px] leading-snug text-muted-foreground">{v.label}</dt>
          <dd className="flex min-w-0 flex-col gap-0.5 font-mono text-[13px] leading-snug tabular-nums wrap-anywhere">
            <Sourced source={v.source}>{v.value}</Sourced>
            {v.extra && <span className="text-muted-foreground">{v.extra}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Notes({ notes }: { notes: StarNote[] }) {
  return (
    <ul className="flex flex-col gap-4">
      {notes.map((n) => (
        <li key={n.title} className="flex gap-2.5">
          {n.tone === "warn" ? (
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warm" />
          ) : (
            <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm leading-snug font-semibold">{n.title}</p>
            <p className="text-[13px] leading-snug text-muted-foreground">{n.text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
