import { useEffect, useLayoutEffect, useRef } from "react";
import {
  BracesIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  InfoIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SparklesIcon,
} from "lucide-react";
import { cn } from "cn";
import { ApiCallsSheet, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { headingLead } from "#/components/apps/head-text";
import type { AppRoute, Example } from "#/components/apps/SearchForm";
import { CARD, CardHeading, CardScroll, NotesFold, type CardNote, type Figure } from "./card";
import { Dock, ExamplesMenu, type ExampleLink, type HelpItem } from "./Dock";
import { Interface } from "./Interface";
import { Facts, FINE_PRINT, type Fact } from "./overlay";
import { PanelSearch, type KeptSearch } from "./SearchBox";
import { FOCUS, GLASS, PLAIN_BUTTON, ROUND_BUTTON } from "./surface";
import { useViewport } from "./Viewport";

export type { ExampleLink, HelpItem } from "./Dock";
export type { Figure } from "./card";

/** A short note on what the visual leaves out, or why. */
export interface Notice {
  tone: "info" | "error";
  text: React.ReactNode;
}

/** What the panel says about the result, once there is one. */
export interface PanelHeader {
  /**
   * The words the page's H1 reads before the title, for search engines and screen readers:
   * "Stellar neighborhood of Proxima Centauri". Not shown.
   */
  lead: string;
  title: string;
  /** Under the title: what it is, in a few words. */
  kind?: React.ReactNode;
  /** The result's one number, large: how far a star is, how many the map holds. */
  figure?: Figure | null;
  /** Beside the title on the bar the card is hidden to: the radius, say. */
  detail?: string;
  /** What can be done with it: Tiles. */
  actions?: React.ReactNode;
  /** A line under the title, such as why a planet's star stands in for it. */
  note?: React.ReactNode;
  /** The result's key values, each with its source. */
  facts?: Fact[];
  /** The calls the page made, for the API calls sheet. */
  origin: string;
  calls: ApiCall[];
}

/** The panel's search: a box that sets `q` on the app's route, with examples for it. */
interface QuerySearch {
  /** The app, where a search goes. */
  to: AppRoute;
  /** The query in the URL, if any. */
  q: string | undefined;
  keep?: KeptSearch;
  placeholder: string;
  /** What the search box asks for, for screen readers. */
  searchLabel: string;
  /** What the submit button does, for screen readers and its tooltip. */
  submitLabel: string;
  /** Queries to offer in the examples menu. */
  examples?: Example[];
  /**
   * Searches to offer after them that set more than the query: the H-R diagram's are
   * filters and selections as well as stars.
   */
  exampleLinks?: ExampleLink[];
  /**
   * Takes a query in place of navigating to it, once the page has hydrated: the neighborhood
   * flies its map there. Before then the box navigates, as without it.
   */
  onSearch?: (query: string) => void;
  search?: undefined;
}

/** Or the app's own search form, for an app that takes more than one query. */
interface OwnSearch {
  search: React.ReactElement;
  /** Searches to offer in the examples menu. */
  examples?: ExampleLink[];
  exampleLinks?: undefined;
  to?: undefined;
  q?: undefined;
  keep?: undefined;
  onSearch?: undefined;
  placeholder?: undefined;
  searchLabel?: undefined;
  submitLabel?: undefined;
}

/** A section of the card. */
const SECTION = "relative flex min-w-0 flex-col gap-3.5 px-3.5 py-3.5 md:gap-4 md:px-5 md:py-5";
/** The hairline between two of them. */
const RULE = "border-t border-white/10";

/**
 * A visual app's interface (Interface): its search, its card and its tools. The card says
 * what the result is (its name, its one number, what can be done with it, its key values),
 * then holds the app's own controls (`children`). What's picked on the visual (the Viewport's
 * `pick`) goes in the same card, over the result. The card can be hidden to a bar and brought
 * back (its button, or I). `inline`, at the top of a page without a visual, the search and the
 * card are plain parts of the page.
 */
export function ViewportPanel(
  props: (QuerySearch | OwnSearch) & {
    pending: boolean;
    header: PanelHeader | null;
    notices?: Notice[];
    /** What to know of every result, folded at the card's end: what the visual leaves out. */
    notes?: CardNote[];
    inline?: boolean;
    /**
     * The visual's keys and gestures, given whether the frame fills the screen, for the ?
     * popover. The keys every Viewport has (F, I) are added after them.
     */
    help?: (fullscreen: boolean) => HelpItem[];
    /** What's picked goes under the app's controls: an activity's step stays first. */
    pickLast?: boolean;
    /**
     * The visual fills the frame, the card and the dock over it, as a map does, rather than
     * sitting in the space they leave.
     */
    fills?: boolean;
    /** Words at the bottom right, on the visual itself: a sky's license. Not on a phone. */
    credit?: React.ReactNode;
    children?: React.ReactNode;
  },
) {
  const { pending, header, notices = [], notes = [], inline = false, children, q } = props;
  const kept = Object.fromEntries(
    Object.entries(props.keep ?? {}).filter(([, v]) => v !== undefined),
  );
  const examples: ExampleLink[] =
    props.search !== undefined
      ? (props.examples ?? [])
      : [
          ...(props.examples ?? []).map((e) => ({
            label: e.query,
            shows: e.shows,
            to: props.to,
            search: { ...kept, q: e.query },
          })),
          ...(props.exampleLinks ?? []),
        ];

  const search =
    props.search !== undefined ? (
      props.search
    ) : (
      <PanelSearch
        to={props.to}
        q={q}
        kept={kept}
        onSearch={props.onSearch}
        pending={pending}
        placeholder={props.placeholder}
        label={props.searchLabel}
        submitLabel={props.submitLabel}
      />
    );

  if (!inline) {
    return (
      <OverVisual
        header={header}
        notices={notices}
        q={q}
        search={search}
        examples={examples}
        help={props.help}
        pickLast={props.pickLast}
        fills={props.fills}
        credit={props.credit}
      >
        {children}
        <NotesFold notes={notes} />
      </OverVisual>
    );
  }
  return (
    <div className="flex w-full flex-col gap-3">
      <div className="w-full md:max-w-102">{search}</div>
      {(header || notices.length > 0 || children || examples.length > 0) && (
        <div className={cn(GLASS, "flex flex-col rounded-[18px]")}>
          <section aria-label="Result" className={SECTION}>
            {header && <Result header={header} notices={notices} columns={4} />}
            {!header && <Notices notices={notices} />}
            {children}
            <NotesFold notes={notes} />
            {(header || examples.length > 0) && (
              <div className="flex flex-wrap gap-2">
                {examples.length > 0 && (
                  <ExamplesMenu
                    examples={examples}
                    trigger={
                      <button type="button" className={PLAIN_BUTTON}>
                        <SparklesIcon />
                        Examples
                      </button>
                    }
                  />
                )}
                {header && (
                  <ApiCallsSheet
                    origin={header.origin}
                    calls={header.calls}
                    trigger={
                      <button type="button" className={PLAIN_BUTTON}>
                        <BracesIcon />
                        API calls
                      </button>
                    }
                  />
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/** What the result is: its name and number, its buttons, values and notices. */
function Result({
  header,
  notices,
  columns,
  small = false,
  className,
}: {
  header: PanelHeader;
  notices: Notice[];
  columns?: 2 | 3 | 4;
  small?: boolean;
  /** The heading's, which leaves room for the card's button. */
  className?: string;
}) {
  return (
    <>
      <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
        <CardHeading
          as="h1"
          lead={headingLead(header.lead)}
          title={header.title}
          kind={header.kind}
          figure={header.figure}
          small={small}
        />
        {header.note && <div className={FINE_PRINT}>{header.note}</div>}
      </div>
      {/* Across a page, the buttons and values keep about the width they have in the card. */}
      {header.actions && (
        <div className={cn("empty:hidden", columns === 4 && "sm:max-w-md")}>{header.actions}</div>
      )}
      {header.facts && header.facts.length > 0 && (
        <Facts
          facts={header.facts}
          columns={columns}
          className={columns === 4 ? "sm:max-w-2xl" : undefined}
        />
      )}
      <Notices notices={notices} />
    </>
  );
}

/** The interface over a visual. */
function OverVisual({
  header,
  notices,
  q,
  search,
  examples,
  help,
  pickLast = false,
  fills = false,
  credit,
  children,
}: {
  header: PanelHeader | null;
  notices: Notice[];
  q: string | undefined;
  search: React.ReactNode;
  examples: ExampleLink[];
  help?: (fullscreen: boolean) => HelpItem[];
  pickLast?: boolean;
  fills?: boolean;
  credit?: React.ReactNode;
  children: React.ReactNode;
}) {
  const viewport = useViewport();
  const { cardOpen: open, setCardOpen, setCard, setReserved, pick } = viewport;
  const hideRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const picked = useRef<HTMLDivElement>(null);

  // Beside the card, the visual keeps clear of the search and the dock too.
  useEffect(() => {
    if (fills) return;
    setReserved({ top: searchRef.current, bottom: dockRef.current });
    return () => setReserved(null);
  }, [fills, setReserved]);

  /** Hides the card or brings it back from one of its buttons, and keeps the focus. */
  function show(next: boolean) {
    setCardOpen(next);
    requestAnimationFrame(() => (next ? hideRef : showRef).current?.focus({ preventScroll: true }));
  }

  const leads = pick !== null && !pickLast;
  useReveal(scroller, picked, leads, () => setCardOpen(true));

  const keys: HelpItem[] = [
    ...(help?.(viewport.fullscreen) ?? []),
    { keys: "I", does: "Hide or show the card" },
    {
      keys: viewport.fullscreen ? "F · Esc" : "F",
      does: viewport.fullscreen ? "Leave full screen" : "Full screen",
    },
  ];

  const pickSection = (
    <div key="pick" ref={picked} className={cn(SECTION, pickLast && RULE)}>
      {pick}
    </div>
  );
  const result = (
    <section key="result" aria-label="Result" className={cn(SECTION, leads && RULE)}>
      <button
        ref={hideRef}
        type="button"
        aria-label="Hide the panel"
        title="Hide the card (I)"
        onClick={() => show(false)}
        className={cn(
          ROUND_BUTTON,
          "absolute top-2 right-2 z-10 text-muted-foreground hover:text-foreground md:top-2.5 md:right-2.5",
        )}
      >
        <PanelLeftCloseIcon className="max-md:hidden" />
        <ChevronDownIcon className="md:hidden" />
      </button>
      {header ? (
        <Result header={header} notices={notices} small={leads} className="pr-9" />
      ) : (
        <Notices notices={notices} />
      )}
      {children}
    </section>
  );

  return (
    <Interface
      beside={fills ? false : open ? "card" : "bar"}
      credit={credit}
      search={<div ref={searchRef}>{search}</div>}
      dock={
        <Dock
          ref={dockRef}
          small={fills ? "strip" : "menu"}
          compact={fills}
          examples={examples}
          help={keys}
          origin={header?.origin ?? ""}
          calls={header?.calls ?? []}
        />
      }
    >
      <section
        // Measured by the Viewport for the space it leaves the visual.
        ref={setCard}
        aria-label="Details"
        // Hidden, it stays mounted, so what's typed in an activity's step is kept.
        className={cn(CARD, !pick && "max-md:max-h-[42%]", !open && "hidden")}
      >
        <CardScroll ref={scroller} className="overscroll-contain">
          {pickLast ? (
            <>
              {result}
              {pick && pickSection}
            </>
          ) : (
            <>
              {pick && pickSection}
              {result}
            </>
          )}
        </CardScroll>
      </section>

      {/* What the card is hidden to: its title, to bring it back. */}
      <button
        ref={showRef}
        type="button"
        onClick={() => show(true)}
        aria-label="Show the panel"
        title="Show the card (I)"
        className={cn(
          GLASS,
          FOCUS,
          "pointer-events-auto flex h-11 min-w-0 items-center gap-2.5 rounded-xl px-3.5 text-sm transition-colors hover:bg-[rgb(28_29_36/0.92)]",
          "max-md:absolute max-md:bottom-2 max-md:left-2 max-md:max-w-[calc(100%-1rem)] md:max-w-full md:shrink-0 md:self-start",
          open && "hidden",
        )}
      >
        <PanelLeftOpenIcon className="size-4.5 shrink-0 text-muted-foreground max-md:hidden" />
        <ChevronUpIcon className="size-4.5 shrink-0 text-muted-foreground md:hidden" />
        <span className="truncate font-semibold">{header?.title ?? q ?? "Details"}</span>
        {header?.detail && <span className="shrink-0 text-muted-foreground">{header.detail}</span>}
      </button>
    </Interface>
  );
}

/**
 * Keeps something newly picked in view. Leading the card, it brings a hidden card back and
 * scrolls it to the top. Last in it, it's scrolled to wherever it lies below what shows, and
 * again as its record arrives.
 */
function useReveal(
  scroller: React.RefObject<HTMLElement | null>,
  picked: React.RefObject<HTMLElement | null>,
  leads: boolean,
  open: () => void,
) {
  // What's picked now, by each section's key (PickSection): their values change as they load.
  const shown = useRef<string[] | null>(null);
  const reopen = useRef(open);
  reopen.current = open;
  useLayoutEffect(() => {
    const sections = [...(picked.current?.querySelectorAll<HTMLElement>("[data-pick]") ?? [])];
    const before = shown.current;
    shown.current = sections.map((s) => s.dataset.pick ?? "");
    const fresh = sections.find((s) => !before?.includes(s.dataset.pick ?? ""));
    if (!leads || !fresh || before === null) return;
    reopen.current();
    // Its top, under the card's own padding.
    scroller.current?.scrollTo({ top: fresh === sections[0] ? 0 : fresh.offsetTop - 16 });
  });
  useEffect(() => {
    const box = scroller.current;
    if (!box || leads) return;
    let frame = 0;
    const reveal = () => {
      frame = 0;
      const section = picked.current;
      if (!section) return;
      const bottom = section.offsetTop + section.offsetHeight;
      if (bottom <= box.scrollTop + box.clientHeight) return;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({
        top: Math.min(section.offsetTop, bottom - box.clientHeight),
        behavior: still ? "auto" : "smooth",
      });
    };
    const watch = new MutationObserver((changes) => {
      const section = picked.current;
      if (!section || frame) return;
      const changed = changes.some(
        (c) => section.contains(c.target) || [...c.addedNodes].includes(section),
      );
      if (!changed) return;
      frame = requestAnimationFrame(reveal);
    });
    watch.observe(box, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [scroller, picked, leads]);
}

/** Notes on what the result leaves out, or why. */
export function Notices({ notices }: { notices: Notice[] }) {
  if (notices.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {notices.map((n, i) => (
        <p
          key={i}
          className={cn(
            "flex items-start gap-2 text-[13px] leading-snug",
            n.tone === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {n.tone === "error" ? (
            <CircleAlertIcon className="mt-px size-4 shrink-0" />
          ) : (
            <InfoIcon className="mt-px size-4 shrink-0" />
          )}
          <span>{n.text}</span>
        </p>
      ))}
    </div>
  );
}
