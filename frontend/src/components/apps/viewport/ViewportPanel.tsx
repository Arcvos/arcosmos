import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  InfoIcon,
  LoaderCircleIcon,
  SearchIcon,
} from "lucide-react";
import { cn } from "cn";
import { ApiCallsSheet, type ApiCall } from "#/components/apps/ApiCallsSheet";
import type { AppRoute, Example } from "#/components/apps/SearchForm";
import { Button } from "#/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#/components/ui/input-group";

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
  /** A line under the title, such as why a planet's star stands in for it. */
  note?: React.ReactNode;
  /** A line of the result's key facts. */
  summary?: React.ReactNode;
  /** The calls the page made, for the API calls sheet. */
  origin: string;
  calls: ApiCall[];
}

/** Search values a new query keeps, such as the neighborhood's radius. */
export type KeptSearch = Record<string, string | boolean | undefined>;

const SURFACE = "rounded-xl border border-border/60 bg-background/80 shadow-lg backdrop-blur-md";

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
  submitLabel: string;
  /** Offered while the app shows its default result, to suggest others. */
  examples?: Example[];
  search?: undefined;
}

/** Or the app's own search form, for an app that takes more than one query. */
interface OwnSearch {
  search: React.ReactElement;
  to?: undefined;
  q?: undefined;
  keep?: undefined;
  placeholder?: undefined;
  searchLabel?: undefined;
  submitLabel?: undefined;
  examples?: undefined;
}

/**
 * A visual app's panel: its search box, what the result is, the app's own controls
 * (`children`), notices and examples. Over a Viewport it hides to a pill; `inline`, at the
 * top of a page without a visual, it stays open.
 */
export function ViewportPanel(
  props: (QuerySearch | OwnSearch) & {
    pending: boolean;
    header: PanelHeader | null;
    notices?: Notice[];
    inline?: boolean;
    children?: React.ReactNode;
  },
) {
  const { pending, header, notices = [], inline = false, children, to, q, examples } = props;
  const [open, setOpen] = useState(true);
  const kept = Object.fromEntries(
    Object.entries(props.keep ?? {}).filter(([, v]) => v !== undefined),
  );

  if (!open && !inline) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Show the search and details"
        className={cn(
          SURFACE,
          "pointer-events-auto inline-flex h-9 max-w-full items-center gap-2 self-start px-3 text-sm hover:border-nebula/60",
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

  return (
    <div
      className={cn(
        SURFACE,
        "pointer-events-auto flex flex-col gap-2.5 p-3 sm:p-3.5",
        inline ? "w-full" : "w-full sm:w-[min(34rem,100%)]",
      )}
    >
      <div className="flex items-center gap-2">
        {props.search !== undefined ? (
          <div className="min-w-0 flex-1">{props.search}</div>
        ) : (
          <PanelSearch
            to={props.to}
            q={q}
            kept={kept}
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
          >
            <ChevronUpIcon />
          </Button>
        )}
      </div>

      {header && (
        <div className="flex flex-col gap-1">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col">
              <span className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                {header.eyebrow}
              </span>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="font-display text-lg leading-tight font-black font-stretch-125% wrap-break-word sm:text-xl">
                  {header.title}
                </h1>
                {header.badge}
              </div>
            </div>
            <div className="shrink-0">
              <ApiCallsSheet origin={header.origin} calls={header.calls} />
            </div>
          </div>
          {header.note && <div className="text-xs text-muted-foreground">{header.note}</div>}
          {header.summary && (
            <div className="text-xs text-foreground/80 sm:text-[13px]">{header.summary}</div>
          )}
        </div>
      )}

      {children}

      {notices.map((n, i) => (
        <p
          key={i}
          className={cn(
            "flex items-start gap-1.5 text-xs",
            n.tone === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {n.tone === "error" ? (
            <CircleAlertIcon className="mt-px size-3.5 shrink-0" />
          ) : (
            <InfoIcon className="mt-px size-3.5 shrink-0" />
          )}
          <span>{n.text}</span>
        </p>
      ))}

      {examples && to && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Try</span>
          {examples.map((e) => (
            <Link
              key={e.query}
              to={to}
              // Each app's search type differs; `keep` holds only keys its own route declares.
              search={{ ...kept, q: e.query } as { q: string }}
              title={e.shows}
              className="inline-flex h-6 items-center rounded-full border border-border bg-background/40 px-2.5 text-xs text-foreground/80 transition-colors hover:border-nebula/60 hover:text-foreground"
            >
              {e.query}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The search box. A plain GET form, so it works before the page hydrates; after that the
 * router navigates. A new query keeps the app's other search values.
 */
function PanelSearch({
  to,
  q,
  kept,
  pending,
  placeholder,
  label,
  submitLabel,
}: {
  to: AppRoute;
  q: string | undefined;
  kept: Record<string, string | boolean | undefined>;
  pending: boolean;
  placeholder: string;
  label: string;
  submitLabel: string;
}) {
  const navigate = useNavigate();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("q");
    const query = typeof value === "string" ? value.trim() : "";
    if (query) void navigate({ to, search: { ...kept, q: query } as { q: string } });
  }

  return (
    <form role="search" action={to} method="get" onSubmit={submit} className="min-w-0 flex-1">
      {Object.entries(kept).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={String(value)} />
      ))}
      <InputGroup className="h-9 rounded-lg bg-card/80 pr-1 dark:bg-card/80">
        <InputGroupAddon className="pl-3">
          <SearchIcon className="size-4" />
        </InputGroupAddon>
        <InputGroupInput
          // Remounted per query, so following a link shows the new query in the box.
          key={q}
          name="q"
          defaultValue={q}
          placeholder={placeholder}
          aria-label={label}
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          required
          className="text-sm"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            type="submit"
            variant="default"
            size="xs"
            disabled={pending}
            className="h-7 rounded-md px-3"
          >
            {pending && <LoaderCircleIcon className="animate-spin" />}
            {submitLabel}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}
