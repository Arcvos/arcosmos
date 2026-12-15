import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  ArrowRightIcon,
  BracesIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  InfoIcon,
  LoaderCircleIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SearchIcon,
  SparklesIcon,
} from "lucide-react";
import { cn } from "cn";
import { ApiCallsSheet, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { headingLead } from "#/components/apps/head-text";
import { NameCompletionBox } from "#/components/apps/NameCompletion";
import type { AppRoute, Example } from "#/components/apps/SearchForm";
import type { AppLabel } from "#/server/api";
import { Button } from "#/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#/components/ui/input-group";
import { usePortalContainer } from "#/components/ui/portal-container";
import { Eyebrow, Facts, SURFACE, type Fact } from "./overlay";
import { FullscreenButton, useViewport } from "./Viewport";
import { containWheel } from "./wheel";

/** A short note on what the visual leaves out, or why. */
export interface Notice {
  tone: "info" | "error";
  text: React.ReactNode;
}

/** What the panel says about the result, once there is one. */
export interface PanelHeader {
  /** Small capitals over the title: what the app shows, such as "Stellar neighborhood of". */
  eyebrow: string;
  title: string;
  /**
   * The words the page's H1 reads before the title, for search engines and screen readers:
   * "Stellar neighborhood of Proxima Centauri". The eyebrow, unless it doesn't read as the
   * title's start ("Constellation 3 of 20").
   */
  heading?: string;
  /** Beside the title: a type badge, say. */
  badge?: React.ReactNode;
  /** Shown beside the title on the tab the inspector slides away to: the radius, say. */
  detail?: string;
  /** Under the title, in mono: the object's position, say. */
  subtitle?: React.ReactNode;
  /** A line under the title, such as why a planet's star stands in for it. */
  note?: React.ReactNode;
  /** The result's key values, each with its source. Two to a row in the inspector. */
  facts?: Fact[];
  /** The calls the page made, for the API calls sheet. */
  origin: string;
  calls: ApiCall[];
  /**
   * After the calls' count on the sheet's button: requests counted as they go, such as the
   * Gaia map's octree files. A component of its own, so its count re-renders alone.
   */
  callsExtra?: React.ReactNode;
}

/** One line of the ? popover: a key or gesture, and what it does. */
export interface HelpItem {
  /** "Shift + drag", "W A S D". */
  keys: string;
  /** "Pan", "Move along the plane". */
  does: string;
}

/** Search values a new query keeps, such as the neighborhood's radius. */
export type KeptSearch = Record<string, string | boolean | undefined>;

/** An example in the panel's menu: a search on an app, and what it shows. */
export interface ExampleLink {
  label: string;
  shows: string;
  to: AppRoute | "/apps/sizes";
  search: KeptSearch;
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

/** A section of the inspector, under a hairline. */
const SECTION = "border-t border-border/60 px-3 py-3 sm:px-3.5";

/** The inspector's slide: quick to start, gentle to settle. */
const SLIDE = "duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none";

/**
 * A visual app's panel. Over a Viewport it is the inspector, everything the app says and
 * offers in one place: its search, then the result (title, key facts, notices), the app's
 * own controls (`children`), the visual's buttons (ViewportControls), what's picked (the
 * Viewport's `bottom`), and a footer with the examples, API calls, keys and full screen (unless
 * the Viewport has it in its corner, `fullscreenCorner`).
 * It slides away to a tab and back (its button, or I). `inline`, at the top of a page
 * without a visual, it is a plain card that stays open.
 */
export function ViewportPanel(
  props: (QuerySearch | OwnSearch) & {
    pending: boolean;
    header: PanelHeader | null;
    notices?: Notice[];
    inline?: boolean;
    /**
     * The visual's keys and gestures, given whether the frame fills the screen, for the ?
     * sheet. The keys every Viewport has (F, I) are added after them.
     */
    help?: (fullscreen: boolean) => HelpItem[];
    children?: React.ReactNode;
  },
) {
  const { pending, header, notices = [], inline = false, help, children, q } = props;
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
      <div className="min-w-0 flex-1">{props.search}</div>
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
  const calls = header && <ApiCallsButton header={header} />;
  const examplesMenu = examples.length > 0 && <ExamplesMenu examples={examples} />;

  if (inline) {
    return (
      <div className={cn(SURFACE, "flex w-full flex-col")}>
        <div className="flex flex-col gap-3 p-3 sm:p-3.5">
          <div className="flex items-center gap-1.5">{search}</div>
          {header && <Heading header={header} />}
          {header?.facts && header.facts.length > 0 && (
            // Across a page, the facts keep the width they have in the inspector.
            <Facts facts={header.facts} columns={4} className="sm:max-w-xl" />
          )}
          <Notices notices={notices} />
          {children}
        </div>
        {(calls || examplesMenu) && (
          <div className="flex items-center gap-1 border-t border-border/60 px-2 py-1.5 sm:px-2.5">
            {examplesMenu}
            <span className="flex-1" />
            {calls}
          </div>
        )}
      </div>
    );
  }

  return (
    <Inspector header={header} q={q} search={search} help={help} footer={[examplesMenu, calls]}>
      {(header || notices.length > 0) && (
        <section aria-label="Result" className={cn(SECTION, "flex flex-col gap-3")}>
          {header && <Heading header={header} />}
          {header?.facts && header.facts.length > 0 && <Facts facts={header.facts} columns={2} />}
          <Notices notices={notices} />
        </section>
      )}
      {children && <div className={cn(SECTION, "flex flex-col gap-3")}>{children}</div>}
    </Inspector>
  );
}

/**
 * The panel over a Viewport: down the frame's left on a desktop, a sheet across its bottom
 * on a phone, sliding off that edge to a tab and back. Its layout box never moves, so the
 * Viewport measures it for the insets while it slides.
 */
function Inspector({
  header,
  q,
  search,
  help,
  footer,
  children,
}: {
  header: PanelHeader | null;
  q: string | undefined;
  search: React.ReactNode;
  help?: (fullscreen: boolean) => HelpItem[];
  /** The examples menu and the API calls, either of which may be missing. */
  footer: React.ReactNode[];
  children: React.ReactNode;
}) {
  const viewport = useViewport();
  // `byScreen`: not slid yet, and closed on a phone only. CSS says which, so the server's
  // page is right before the script knows the screen.
  const { inspectorOpen: open, inspectorByScreen: byScreen, setInspectorOpen } = viewport;
  const hideRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const { setInspector } = viewport;
  // Measured by the Viewport for the free area; and a scroll over it scrolls it, or nothing:
  // the pointer is in the app, so the page stays put.
  const release = useRef<() => void>(undefined);
  const attach = useCallback(
    (el: HTMLElement | null) => {
      release.current?.();
      release.current = el ? containWheel(el) : undefined;
      setInspector(el);
    },
    [setInspector],
  );
  const selection = useRef<HTMLDivElement>(null);

  /** Slides the inspector away or back from one of its buttons, and keeps the focus. */
  function slide(next: boolean) {
    setInspectorOpen(next);
    requestAnimationFrame(() => (next ? hideRef : showRef).current?.focus({ preventScroll: true }));
  }

  // Something picked appears in the last section, which may be below what the inspector
  // shows: scroll it into view, under the search, which stays put. A new pick, or its
  // record arriving, changes what's inside, so every change there is followed, once a frame.
  useEffect(() => {
    const box = scroller.current;
    const section = selection.current;
    if (!box || !section) return;
    let frame = 0;
    const reveal = () => {
      frame = 0;
      if (!section.firstElementChild) return;
      const top = section.offsetTop - (head.current?.offsetHeight ?? 0);
      const bottom = section.offsetTop + section.offsetHeight;
      if (bottom <= box.scrollTop + box.clientHeight) return;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({
        top: Math.min(top, bottom - box.clientHeight),
        behavior: still ? "auto" : "smooth",
      });
    };
    const watch = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(reveal);
    });
    watch.observe(section, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const keys: HelpItem[] = [
    ...(help?.(viewport.fullscreen) ?? []),
    { keys: "I", does: "Hide or show this panel" },
    {
      keys: viewport.fullscreen ? "F · Esc" : "F",
      does: viewport.fullscreen ? "Leave full screen" : "Full screen",
    },
  ];

  return (
    <>
      <aside
        ref={attach}
        aria-label="Search and details"
        inert={!open}
        className={cn(
          SURFACE,
          "pointer-events-auto absolute inset-x-2 bottom-2 flex max-h-[min(50%,32rem)] flex-col overflow-hidden",
          "sm:inset-x-auto sm:top-3 sm:bottom-3 sm:left-3 sm:max-h-none sm:w-[min(22rem,calc(100%-1.5rem))]",
          "transition-[translate,opacity]",
          SLIDE,
          byScreen
            ? "max-sm:translate-y-[calc(100%+1rem)] max-sm:opacity-0"
            : !open &&
                "translate-y-[calc(100%+1rem)] opacity-0 sm:translate-x-[calc(-100%-1rem)] sm:translate-y-0",
        )}
      >
        <div
          ref={scroller}
          className="relative flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-width:thin]"
        >
          {/* The search stays at the top while the rest scrolls under it. */}
          <div
            ref={head}
            className="sticky top-0 z-10 flex items-center gap-1.5 bg-background/90 p-3 backdrop-blur-xl"
          >
            {search}
            <Button
              ref={hideRef}
              variant="ghost"
              size="icon-sm"
              aria-label="Hide the panel"
              title="Hide the panel (I)"
              onClick={() => slide(false)}
              className="shrink-0 text-muted-foreground"
            >
              <PanelLeftCloseIcon className="max-sm:hidden" />
              <ChevronDownIcon className="sm:hidden" />
            </Button>
          </div>
          {children}
          <div
            ref={viewport.setControls}
            role="group"
            aria-label="View"
            className={cn(SECTION, "flex flex-wrap items-center gap-1 py-2 sm:py-2 empty:hidden")}
          />
          <div ref={selection} className={cn(SECTION, "flex flex-col gap-4 empty:hidden")}>
            {viewport.selection}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 border-t border-border/60 px-2 py-1.5">
          {footer[0]}
          <span className="flex-1" />
          {footer[1]}
          <HelpButton items={keys} />
          {!viewport.fullscreenCorner && (
            <FullscreenButton size="icon-sm" className="text-muted-foreground" />
          )}
        </div>
      </aside>

      {/* The tab the inspector slides away to: its title, to bring it back, and full screen
          unless the frame has it in its corner. */}
      <div
        inert={open}
        className={cn(
          "absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] gap-1.5 sm:top-3 sm:bottom-auto sm:left-3",
          "transition-[translate,opacity] duration-200 motion-reduce:transition-none",
          byScreen
            ? "pointer-events-auto sm:pointer-events-none sm:-translate-x-2 sm:opacity-0"
            : open
              ? "pointer-events-none translate-y-2 opacity-0 sm:-translate-x-2 sm:translate-y-0"
              : "pointer-events-auto delay-150",
        )}
      >
        <button
          ref={showRef}
          type="button"
          onClick={() => slide(true)}
          aria-label="Show the panel"
          title="Show the panel (I)"
          className={cn(
            SURFACE,
            "inline-flex h-9 min-w-0 items-center gap-2 px-3 text-sm transition-colors hover:border-nebula/60",
          )}
        >
          <PanelLeftOpenIcon className="size-4 shrink-0 text-muted-foreground max-sm:hidden" />
          <ChevronUpIcon className="size-4 shrink-0 text-muted-foreground sm:hidden" />
          <span className="truncate font-medium">{header?.title ?? q ?? "Search"}</span>
          {header?.detail && (
            <span className="shrink-0 text-muted-foreground">· {header.detail}</span>
          )}
        </button>
        {!viewport.fullscreenCorner && (
          <div className={cn(SURFACE, "shrink-0 overflow-hidden rounded-lg")}>
            <FullscreenButton size="icon-lg" className="rounded-none" />
          </div>
        )}
      </div>
    </>
  );
}

/**
 * What the result is: the eyebrow, the title and its badge, and the lines under it. The H1
 * reads the eyebrow (or the header's own `heading`) before the title, so a page's heading
 * names what the app shows as well as the result, "Star size comparison: Sun vs Betelgeuse",
 * where on screen the eyebrow stands over it.
 */
function Heading({ header }: { header: PanelHeader }) {
  const lead = header.heading ?? header.eyebrow;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {/* Read as the H1's start; said twice, it would be heard twice. */}
      <Eyebrow aria-hidden={lead === header.eyebrow || undefined}>{header.eyebrow}</Eyebrow>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <h1 className="font-display text-xl leading-tight font-black font-stretch-125% wrap-break-word">
          <span className="sr-only">{headingLead(lead)}</span>
          {header.title}
        </h1>
        {header.badge}
      </div>
      {header.subtitle && (
        <div className="font-mono text-xs text-muted-foreground tabular-nums">
          {header.subtitle}
        </div>
      )}
      {header.note && (
        <div className="pt-0.5 text-xs leading-relaxed text-muted-foreground">{header.note}</div>
      )}
    </div>
  );
}

/** Notes on what the result leaves out, or why, as the inspector lists them. */
export function Notices({ notices }: { notices: Notice[] }) {
  return notices.map((n, i) => (
    <p
      key={i}
      className={cn(
        "flex items-start gap-1.5 text-xs leading-relaxed",
        n.tone === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {n.tone === "error" ? (
        <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
      ) : (
        <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
      )}
      <span>{n.text}</span>
    </p>
  ));
}

/** The calls the page made, opening the sheet that shows them. */
function ApiCallsButton({ header }: { header: PanelHeader }) {
  return (
    <ApiCallsSheet
      origin={header.origin}
      calls={header.calls}
      trigger={
        <Button variant="ghost" size="xs" className="text-muted-foreground">
          <BracesIcon data-icon="inline-start" />
          API calls
          <span className="font-mono text-[10px] text-muted-foreground/80">
            {header.calls.length}
          </span>
          {header.callsExtra}
        </Button>
      }
    />
  );
}

/** The ? popover: the visual's keys and gestures, and the frame's own. */
function HelpButton({ items }: { items: HelpItem[] }) {
  const container = usePortalContainer();
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Keys and gestures"
          title="Keys and gestures"
          className="text-muted-foreground"
        >
          <CircleHelpIcon />
        </Button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal container={container}>
        <PopoverPrimitive.Content
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 w-72 max-w-[calc(100vw-1rem)] rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10"
        >
          <p className="text-xs font-medium">Keys and gestures</p>
          <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs leading-snug">
            {items.map((item) => (
              <Fragment key={`${item.keys}|${item.does}`}>
                <dt className="font-mono text-[11px] text-foreground/90">{item.keys}</dt>
                <dd className="text-muted-foreground">{item.does}</dd>
              </Fragment>
            ))}
          </dl>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/** Example searches, each with what it shows. */
function ExamplesMenu({ examples }: { examples: ExampleLink[] }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="xs" className="text-muted-foreground">
          <SparklesIcon data-icon="inline-start" />
          Examples
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
          Try
        </DropdownMenuLabel>
        {examples.map((e) => (
          <DropdownMenuItem key={e.label} asChild>
            <Link
              to={e.to}
              // Each app's search type differs; `search` holds only keys its own route declares.
              search={e.search as { q: string }}
              className="flex flex-col items-start gap-0 py-1 leading-snug"
            >
              <span className="text-sm text-foreground">{e.label}</span>
              <span className="text-xs text-muted-foreground">{e.shows}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The label each app's calls carry, for its search box's name completion. */
const APP_LABELS: Record<AppRoute, AppLabel> = {
  "/apps/lookup": "lookup",
  "/apps/system": "system",
  "/apps/neighborhood": "neighborhood",
  "/apps/gaia": "gaia",
  "/apps/hr": "hr",
  "/apps/habitable-zone": "habitable-zone",
};

/**
 * The search box. A plain GET form, so it works before the page hydrates; after that the
 * router navigates, or `onSearch` takes the query. A new query keeps the app's other search
 * values. Names complete as they are typed (NameCompletionBox); picking one searches for it.
 */
function PanelSearch({
  to,
  q,
  kept,
  onSearch,
  pending,
  placeholder,
  label,
  submitLabel,
}: {
  to: AppRoute;
  q: string | undefined;
  kept: Record<string, string | boolean | undefined>;
  onSearch?: (query: string) => void;
  pending: boolean;
  placeholder: string;
  label: string;
  submitLabel: string;
}) {
  const navigate = useNavigate();
  const [value, setValue] = useState(q ?? "");
  // A new query, as from following a link, shows in the box.
  const [shown, setShown] = useState(q);
  if (shown !== q) {
    setShown(q);
    setValue(q ?? "");
  }

  function search(query: string) {
    if (onSearch) onSearch(query);
    else void navigate({ to, search: { ...kept, q: query } as { q: string } });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = new FormData(event.currentTarget).get("q");
    const query = typeof typed === "string" ? typed.trim() : "";
    if (query) search(query);
  }

  return (
    <form role="search" action={to} method="get" onSubmit={submit} className="min-w-0 flex-1">
      {Object.entries(kept).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={String(value)} />
      ))}
      <NameCompletionBox
        app={APP_LABELS[to]}
        value={value}
        onValueChange={setValue}
        onPick={(completion) => {
          setValue(completion.name);
          search(completion.query);
        }}
      >
        {(completion) => (
          <InputGroup className="h-9 rounded-lg bg-card/70 pr-1 dark:bg-card/70">
            <InputGroupAddon className="pl-3">
              <SearchIcon className="size-4" />
            </InputGroupAddon>
            <InputGroupInput
              {...completion}
              name="q"
              placeholder={placeholder}
              aria-label={label}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              required
              className="text-sm"
            />
            <InputGroupAddon align="inline-end">
              <SubmitButton pending={pending} label={submitLabel} />
            </InputGroupAddon>
          </InputGroup>
        )}
      </NameCompletionBox>
    </form>
  );
}

/** A search's submit: an arrow, or a spinner while the result loads. */
export function SubmitButton({ pending, label }: { pending: boolean; label: string }) {
  return (
    <InputGroupButton
      type="submit"
      variant="default"
      size="icon-xs"
      disabled={pending}
      aria-label={label}
      title={label}
      className="size-7 rounded-md"
    >
      {pending ? <LoaderCircleIcon className="animate-spin" /> : <ArrowRightIcon />}
    </InputGroupButton>
  );
}
