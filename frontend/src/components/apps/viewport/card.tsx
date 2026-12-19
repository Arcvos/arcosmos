// The card every app's interface is built around: what the result is, or what's picked, with
// its name large, its one number, its buttons as icons over words, and its values in tabs. The
// Gaia viewer's picked star, the object lookup and the other apps' panels are all made of these
// pieces, each taking only those it has a use for: a portrait across the top, say.
import { Children, createContext, Fragment, isValidElement, useContext, useState } from "react";
import { Slot, Tabs as TabsPrimitive } from "radix-ui";
import {
  ChevronDownIcon,
  InfoIcon,
  LoaderCircleIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { Facts, GroupLabel, segment, SEGMENTS, Sourced, type Fact } from "./overlay";
import { FOCUS, GLASS, MAIN, ROUND_BUTTON } from "./surface";

/** The card over a visual: a column's on a wide screen, a sheet across the bottom on a phone. */
export const CARD = cn(
  GLASS,
  "pointer-events-auto flex min-h-0 flex-col overflow-hidden rounded-[18px] @container",
  "animate-in duration-300 fade-in-0 motion-reduce:animate-none",
  "max-md:absolute max-md:inset-x-2 max-md:bottom-2 max-md:max-h-[46%] max-md:slide-in-from-bottom-6",
  "md:relative md:slide-in-from-left-6",
);

/**
 * The card's inside, which scrolls. It's laid out as wide as the card with a scrollbar or
 * without, which lies over its margin. Narrowed by one, as a tab with more in it would, it would
 * shift everything in it and resize a portrait's canvas, which clears it: the star flashed.
 */
export function CardScroll({
  ref,
  className,
  children,
}: {
  ref?: React.Ref<HTMLDivElement>;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      ref={ref}
      className={cn("min-h-0 overflow-x-hidden overflow-y-auto [scrollbar-width:thin]", className)}
    >
      <div className="w-[100cqw]">{children}</div>
    </div>
  );
}

/** The one number a result or a pick leads with: "562 light-years away". */
export interface Figure {
  value: string;
  /** What it counts or measures, after it. */
  unit: string;
  /** Its uncertainty with its unit, "± 39 ly". Left out on a phone. */
  error?: string | null;
  /** Where it comes from, on hover. */
  source?: React.ReactNode;
}

/** How loading something in the card is going. */
export interface CardStatus {
  text: string;
  tone: "busy" | "plain" | "error";
}

/**
 * What the card is about: its name, what it is, its one number, and how loading more is going.
 * A long name is set smaller. `small` is for a result under something picked, which leads.
 */
export function CardHeading({
  as: Title = "h2",
  lead,
  title,
  kind,
  figure,
  status,
  small = false,
  className,
}: {
  as?: "h1" | "h2";
  /** Read before the title by a search engine or a screen reader, not shown. */
  lead?: string;
  title: string;
  kind?: React.ReactNode;
  figure?: Figure | null;
  status?: CardStatus | null;
  small?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <Title
        className={cn(
          "font-display leading-tight font-black font-stretch-125% wrap-anywhere",
          small
            ? "text-base md:text-lg"
            : title.length > 18
              ? "text-[15px] md:text-xl"
              : title.length > 12
                ? "text-[17px] md:text-2xl lg:text-[27px]"
                : "text-xl md:text-[27px]",
        )}
      >
        {lead && <span className="sr-only">{lead}</span>}
        {title}
      </Title>
      {kind && <div className="text-sm leading-snug text-muted-foreground">{kind}</div>}
      {figure && (
        <p className={cn("text-sm text-muted-foreground tabular-nums", !small && "md:pt-1.5")}>
          <Sourced source={figure.source}>
            <span
              className={cn(
                "leading-tight font-semibold text-foreground",
                small ? "text-base" : "text-lg md:text-xl",
              )}
            >
              {figure.value}
            </span>{" "}
            <span className={cn("font-medium text-foreground", !small && "md:text-base")}>
              {figure.unit}
            </span>
          </Sourced>
          {figure.error && <span className="whitespace-nowrap max-md:hidden"> {figure.error}</span>}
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

/**
 * Something picked on the visual, as a section of the card, with a button to clear it. It has
 * no padding of its own: the card, or a lab's, gives it. After another, a hairline parts them.
 */
export function PickSection({
  label,
  pickKey,
  clearLabel = "Clear the pick",
  onClear,
  title,
  kind,
  figure,
  status,
  children,
}: {
  /** What it is to the app: "Picked star", "Selection". Read out, not shown. */
  label: string;
  /**
   * Tells one pick from the next, so the card shows a new one (ViewportPanel's useReveal).
   * Its title does, unless that changes while the pick stays.
   */
  pickKey?: string;
  clearLabel?: string;
  /** None for something that can't be cleared, as the planet a system's page shows. */
  onClear?: () => void;
  title: string;
  kind?: React.ReactNode;
  figure?: Figure | null;
  status?: CardStatus | null;
  children?: React.ReactNode;
}) {
  return (
    <section
      aria-label={label}
      data-pick={pickKey ?? title}
      className={cn(
        "relative flex min-w-0 flex-col gap-3.5 md:gap-4",
        "[section+&]:mt-3.5 [section+&]:before:absolute [section+&]:before:inset-x-0 [section+&]:before:-top-3.5 [section+&]:before:h-px [section+&]:before:bg-white/10 md:[section+&]:mt-4 md:[section+&]:before:-top-4",
      )}
    >
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label={clearLabel}
          title={clearLabel}
          className={cn(ROUND_BUTTON, "absolute -top-1.5 -right-1.5 md:-top-2.5 md:-right-2.5")}
        >
          <XIcon />
        </button>
      )}
      <CardHeading
        title={title}
        kind={kind}
        figure={figure}
        status={status}
        className={onClear && "pr-9"}
      />
      {children}
    </section>
  );
}

/** A part of a card under what it says, a hairline over it: an app's controls, a caption. */
export function CardPart({
  label,
  hint,
  className,
  children,
}: {
  label?: string;
  /** A Hint beside the label. */
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-3 border-t border-white/10 pt-3.5 md:pt-4",
        className,
      )}
    >
      {label && (
        <GroupLabel>
          {label}
          {hint}
        </GroupLabel>
      )}
      {children}
    </div>
  );
}

/** One or two Tiles, which lie across a phone's sheet; more are narrow there too. */
const FewTiles = createContext(false);

/** The elements among some children, those inside fragments too, so each can be counted. */
function elements(children: React.ReactNode): React.ReactNode[] {
  return Children.toArray(children).flatMap((child): React.ReactNode[] =>
    isValidElement<{ children?: React.ReactNode }>(child) && child.type === Fragment
      ? elements(child.props.children).map((inner, i) => (
          <Fragment key={`${child.key}/${i}`}>{inner}</Fragment>
        ))
      : [child],
  );
}

/** A row of Tiles, each as wide as the next: what can be done with what the card shows. */
export function Tiles({ label, children }: { label: string; children: React.ReactNode }) {
  const tiles = elements(children);
  if (tiles.length === 0) return null;
  return (
    <FewTiles.Provider value={tiles.length <= 2}>
      <div
        role="group"
        aria-label={label}
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}
      >
        {tiles}
      </div>
    </FewTiles.Provider>
  );
}

/**
 * One of the card's buttons, an icon over its word; a link as its child, `asChild`. `main` for
 * the one thing most worth doing, `on` for one that is on.
 */
export function Tile({
  kind = "plain",
  asChild = false,
  ...props
}: Omit<React.ComponentProps<"button">, "className"> & {
  kind?: "main" | "on" | "plain";
  asChild?: boolean;
}) {
  const few = useContext(FewTiles);
  const Element = asChild ? Slot.Root : "button";
  return (
    <Element
      {...(asChild ? {} : { type: "button" as const })}
      {...props}
      className={cn(
        FOCUS,
        "flex min-w-0 items-center justify-center rounded-xl border text-center text-[13px] leading-tight font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5.5 [&_svg]:shrink-0",
        // One alone is a row across the card, not a slab.
        "only:h-12 only:gap-2.5 only:text-sm not-only:md:h-18 not-only:md:flex-col not-only:md:gap-1.5 not-only:md:[@media(max-height:690px)]:h-15",
        few
          ? "max-md:h-12 max-md:gap-2.5 max-md:text-sm"
          : "max-md:h-15 max-md:flex-col max-md:gap-1",
        kind === "main" && MAIN,
        kind === "on" && "border-nebula bg-nebula/30 hover:bg-nebula/40",
        kind === "plain" && "border-white/15 bg-white/7 hover:bg-white/14",
      )}
    />
  );
}

/** A small disk beside a large one, drawn as lucide's icons are: a size comparison. */
export function BesideIcon() {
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

/** A value in full, in the list of all of them. */
export interface FullValue {
  label: string;
  value: React.ReactNode;
  /** Under the value, muted. */
  extra?: React.ReactNode;
  source?: React.ReactNode;
}

/** Something to know of the values: a caution, or a plain note. */
export interface CardNote {
  tone: "warn" | "info";
  title: string;
  text: React.ReactNode;
}

/** Values at a glance, all of them in full, and what to know of them, in a tab each. */
export function ValueTabs({
  label,
  facts,
  columns,
  values,
  notes,
}: {
  /** What they're about, for screen readers: "About this star". */
  label: string;
  facts: Fact[];
  columns?: 2 | 3;
  values: FullValue[];
  notes: CardNote[];
}) {
  const tabs: { id: string; label: string }[] = [
    ...(facts.length > 0 ? [{ id: "key", label: "Key values" }] : []),
    ...(values.length > 0 ? [{ id: "all", label: "All values" }] : []),
    ...(notes.length > 0 ? [{ id: "notes", label: "Notes" }] : []),
  ];
  // The first, until one is chosen: a searched star has key values only once its row loads.
  const [chosen, setTab] = useState<string | null>(null);
  const tab = tabs.find((t) => t.id === chosen)?.id ?? tabs[0]?.id;
  if (!tab) return null;
  return (
    <TabsPrimitive.Root
      value={tab}
      onValueChange={setTab}
      className="flex min-w-0 flex-col gap-3.5 md:gap-4"
    >
      {tabs.length > 1 && (
        <TabsPrimitive.List aria-label={label} className={SEGMENTS}>
          {tabs.map((t) => (
            <TabsPrimitive.Trigger
              key={t.id}
              value={t.id}
              // Radix moves the focus here by script, which rings the tab as the Tab key would.
              // So the mouse changes the tab, and the focus stays on the visual, its keys working.
              onMouseDown={(event) => {
                event.preventDefault();
                if (event.button === 0) setTab(t.id);
              }}
              className={cn(segment(t.id === tab), "flex-1")}
            >
              {t.label}
              {t.id === "notes" && <NoteCount notes={notes} />}
            </TabsPrimitive.Trigger>
          ))}
        </TabsPrimitive.List>
      )}
      <TabsPrimitive.Content value="key" className="outline-none">
        <Facts facts={facts} columns={columns} />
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

/** How many notes there are, in amber where one is a caution. */
function NoteCount({ notes }: { notes: CardNote[] }) {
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

/** Every value in full, as published. A derived one shows as computed on hover. */
export function AllValues({ values }: { values: FullValue[] }) {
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

/**
 * The same notes folded under their count, for a card whose values aren't in tabs: what the
 * visual leaves out, say. In the page's HTML all the same.
 */
export function NotesFold({ notes }: { notes: CardNote[] }) {
  if (notes.length === 0) return null;
  return (
    <details className="group border-t border-white/10 pt-2 md:pt-2.5">
      <summary
        className={cn(
          FOCUS,
          "-mx-2 flex h-9.5 cursor-pointer list-none items-center gap-2 rounded-[10px] px-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-white/7 hover:text-foreground [&::-webkit-details-marker]:hidden",
        )}
      >
        Notes
        <NoteCount notes={notes} />
        <ChevronDownIcon className="ml-auto size-4.5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="pt-2.5">
        <Notes notes={notes} />
      </div>
    </details>
  );
}

function Notes({ notes }: { notes: CardNote[] }) {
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
