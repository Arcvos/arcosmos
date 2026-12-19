import { Fragment, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Popover as PopoverPrimitive } from "radix-ui";
import { BracesIcon, CircleHelpIcon, EllipsisIcon, SparklesIcon } from "lucide-react";
import { cn } from "cn";
import { ApiCallsSheet, type ApiCall } from "#/components/apps/ApiCallsSheet";
import type { AppRoute } from "#/components/apps/SearchForm";
import { Button } from "#/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { usePortalContainer } from "#/components/ui/portal-container";
import { GLASS, MENU } from "#/components/ui/looks";
import type { KeptSearch } from "./SearchBox";
import { ButtonWord, useViewport } from "./Viewport";

/** One line of the ? popover: a key or gesture, and what it does. */
export interface HelpItem {
  /** "Shift + drag", "W A S D". */
  keys: string;
  /** "Pan", "Move along the plane". */
  does: string;
}

/** An example in the dock's menu: a search on an app, and what it shows. */
export interface ExampleLink {
  label: string;
  shows: string;
  to: AppRoute | "/apps/sizes";
  search: KeptSearch;
}

/**
 * The visual's tools, along the foot of the frame: its own buttons (ViewportControls), then
 * the examples, the keys and gestures, and the API calls. A row with its words on a wide
 * screen, icons alone on a narrower one. On a small one they're at the top right beside full
 * screen: a `strip` down the side with the ones used most, the rest under "More tools"; or, as a
 * `menu`, all of them under it, for a visual that would lose its edge to a strip.
 *
 * A visual's button gives its word in a ButtonWord. `data-control="zoom"` leaves the button out
 * on a small screen, where pinching zooms, and `data-control="hide"` puts it under "More tools".
 */
export function Dock({
  small,
  examples = [],
  help,
  origin,
  calls,
  compact = false,
  ref,
}: {
  /** What it becomes on a small screen. */
  small: "strip" | "menu";
  examples?: ExampleLink[];
  help: HelpItem[];
  origin: string;
  calls: ApiCall[];
  /** The visual has many buttons, so the examples and the API calls go without their words. */
  compact?: boolean;
  ref?: React.Ref<HTMLDivElement>;
}) {
  const { setControls } = useViewport();
  const [more, setMore] = useState(false);
  const menu = small === "menu";
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Tools"
      className={cn(
        GLASS,
        "pointer-events-auto flex rounded-2xl p-1",
        "max-lg:absolute max-lg:flex-col max-lg:rounded-xl max-lg:p-0.5",
        menu ? "max-lg:top-3 max-lg:right-17 max-lg:z-10" : "max-lg:top-18 max-lg:right-3",
        "lg:items-center",
        "[&_button]:size-10.5 [&_button]:rounded-lg [&_button]:text-foreground/85 [&_button]:hover:bg-secondary [&_button]:hover:text-foreground [&_button]:aria-expanded:bg-white/12 [&_button]:aria-pressed:bg-nebula/40 lg:[&_button]:size-11 [&_button]:text-sm [&_button_svg]:size-4",
        // Pinching and scrolling zoom a small screen.
        "max-lg:[&_[data-control=zoom]]:hidden",
        !more && "max-lg:[&_[data-control=hide]]:hidden",
        "lg:[&_[data-control=divider]]:mx-1.5 lg:[&_[data-control=divider]]:block lg:[&_[data-control=divider]]:h-6 lg:[&_[data-control=divider]]:w-px lg:[&_[data-control=divider]]:bg-white/15",
        // None after a visual's buttons where it has none.
        "lg:[&_[role=group]:empty+[data-control=divider]]:hidden",
        // The words, where there's room for them beside the card and the credit.
        "xl:[&_[data-label]]:inline xl:[&_button:has([data-label])]:w-auto xl:[&_button:has([data-label])]:gap-2 xl:[&_button:has([data-label])]:px-3 xl:[&_button:has([data-label])]:font-semibold",
      )}
    >
      <div
        ref={setControls}
        role="group"
        aria-label="View"
        className={menu && !more ? "contents max-lg:hidden" : "contents"}
      />
      <span data-control="divider" aria-hidden="true" className="hidden" />
      <div className={cn("contents", !more && "max-lg:hidden")}>
        {examples.length > 0 && <ExamplesMenu examples={examples} word={!compact} />}
        <HelpButton items={help} />
        <ApiCallsSheet
          origin={origin}
          calls={calls}
          trigger={
            <Button
              variant="quiet"
              size="icon"
              aria-label="API calls"
              title="The API calls behind this page"
            >
              <BracesIcon />
              {!compact && <ButtonWord>API calls</ButtonWord>}
            </Button>
          }
        />
      </div>
      <Button
        variant="quiet"
        size="icon"
        aria-label={more ? "Fewer tools" : "More tools"}
        aria-expanded={more}
        title={more ? "Fewer tools" : "More tools"}
        onClick={() => setMore(!more)}
        className={cn("lg:hidden", menu && "order-first")}
      >
        <EllipsisIcon />
      </Button>
    </div>
  );
}

/** The ? popover: the visual's keys and gestures, and the frame's own. */
export function HelpButton({ items }: { items: HelpItem[] }) {
  const container = usePortalContainer();
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <Button
          variant="quiet"
          size="icon"
          aria-label="Keys and gestures"
          title="Keys and gestures"
        >
          <CircleHelpIcon />
        </Button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal container={container}>
        <PopoverPrimitive.Content
          side="top"
          align="end"
          sideOffset={14}
          collisionPadding={8}
          className={cn(MENU, "w-80 max-w-[calc(100vw-1rem)] p-4")}
        >
          <p className="text-sm font-semibold">Keys and gestures</p>
          <dl className="mt-2.5 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs leading-snug">
            {items.map((item) => (
              <Fragment key={`${item.keys}|${item.does}`}>
                <dt className="font-semibold text-foreground/85">{item.keys}</dt>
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
export function ExamplesMenu({
  examples,
  word = true,
  trigger,
}: {
  examples: ExampleLink[];
  /** The dock's button says "Examples" where there's room. */
  word?: boolean;
  /** In place of the dock's button. */
  trigger?: React.ReactElement;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {trigger ?? (
          <Button variant="quiet" size="icon" aria-label="Examples" title="Examples to try">
            <SparklesIcon />
            {word && <ButtonWord>Examples</ButtonWord>}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="center"
        sideOffset={14}
        collisionPadding={8}
        className={cn(MENU, "w-84 max-w-[calc(100vw-1rem)] p-1.5")}
      >
        {examples.map((e) => (
          <DropdownMenuItem key={e.label} asChild>
            <Link
              to={e.to}
              // Each app's search type differs; `search` holds only keys its own route declares.
              search={e.search as { q: string }}
              className="flex flex-col items-start gap-0.5 rounded-lg px-3 py-2 leading-snug focus:bg-secondary"
            >
              <span className="text-sm font-semibold text-foreground">{e.label}</span>
              <span className="text-xs text-muted-foreground">{e.shows}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
