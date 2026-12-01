import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  BracesIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  InfoIcon,
  LoaderCircleIcon,
  SearchIcon,
  SparklesIcon,
} from "lucide-react";
import { cn } from "cn";
import { ApiCallsSheet, type ApiCall } from "#/components/apps/ApiCallsSheet";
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
import { Eyebrow, Facts, SURFACE, type Fact } from "./overlay";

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
  /** Beside the title: a type badge, say. */
  badge?: React.ReactNode;
  /** Shown beside the title in the pill the panel hides to: the radius, say. */
  detail?: string;
  /** Under the title, in mono: the object's position, say. */
  subtitle?: React.ReactNode;
  /** A line under the title, such as why a planet's star stands in for it. */
  note?: React.ReactNode;
  /** The result's key values, each with its source. Four at most read well. */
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

/**
 * A visual app's panel: its search box, what the result is and its key facts, the app's
 * own controls (`children`) and notices, then a footer with the API calls and examples.
 * Over a Viewport it hides to a pill; `inline`, at the top of a page without a visual, it
 * stays open.
 */
export function ViewportPanel(
  props: (QuerySearch | OwnSearch) & {
    pending: boolean;
    header: PanelHeader | null;
    notices?: Notice[];
    inline?: boolean;
    /**
     * A narrower panel, its facts two to a row, for a visual that needs the frame's middle:
     * the constellations' carousel.
     */
    narrow?: boolean;
    children?: React.ReactNode;
  },
) {
  const { pending, header, notices = [], inline = false, narrow = false, children, q } = props;
  const [open, setOpen] = useState(true);
  const kept = Object.fromEntries(
    Object.entries(props.keep ?? {}).filter(([, v]) => v !== undefined),
  );
  const examples: ExampleLink[] | undefined =
    props.search !== undefined
      ? props.examples
      : [
          ...(props.examples ?? []).map((e) => ({
            label: e.query,
            shows: e.shows,
            to: props.to,
            search: { ...kept, q: e.query },
          })),
          ...(props.exampleLinks ?? []),
        ];

  if (!open && !inline) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Show the search and details"
        className={cn(
          SURFACE,
          "pointer-events-auto inline-flex h-9 max-w-full items-center gap-2 self-start px-3 text-sm transition-colors hover:border-nebula/60",
        )}
      >
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">{header?.title ?? q ?? "Search"}</span>
        {header?.detail && (
          <span className="shrink-0 text-muted-foreground">· {header.detail}</span>
        )}
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>
    );
  }

  const hasFooter = header !== null || (examples?.length ?? 0) > 0;

  return (
    <div
      className={cn(
        SURFACE,
        "pointer-events-auto flex flex-col",
        inline
          ? "w-full"
          : narrow
            ? "w-full sm:w-[min(22rem,100%)]"
            : "w-full sm:w-[min(32rem,100%)]",
      )}
    >
      <div className="flex flex-col gap-3 p-3 sm:p-3.5">
        <div className="flex items-center gap-1.5">
          {props.search !== undefined ? (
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
          )}
          {!inline && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Hide the search and details"
              title="Hide"
              onClick={() => setOpen(false)}
              className="text-muted-foreground"
            >
              <ChevronUpIcon />
            </Button>
          )}
        </div>

        {header && (
          <div className="flex min-w-0 flex-col gap-1">
            <Eyebrow>{header.eyebrow}</Eyebrow>
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="font-display text-xl leading-tight font-black font-stretch-125% wrap-break-word">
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
              <div className="pt-0.5 text-xs leading-relaxed text-muted-foreground">
                {header.note}
              </div>
            )}
          </div>
        )}

        {header?.facts && header.facts.length > 0 && (
          // Inline, across a page, the facts keep the width they have over the frame.
          <Facts
            facts={header.facts}
            columns={narrow && !inline ? 2 : 4}
            className={inline ? "sm:max-w-xl" : undefined}
          />
        )}

        {children}

        {notices.map((n, i) => (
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
        ))}
      </div>

      {hasFooter && (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-2 py-1.5 sm:px-2.5">
          {header ? (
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
          ) : (
            <span />
          )}
          {examples && examples.length > 0 && <ExamplesMenu examples={examples} />}
        </div>
      )}
    </div>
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
      <DropdownMenuContent align="end" className="w-72">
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
