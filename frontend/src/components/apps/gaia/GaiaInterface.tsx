// The Gaia viewer's interface over its map, in place of the other apps' one inspector: the
// search at the top left, the picked star's card under it, the map's tools in a dock along the
// foot, full screen in the corner, and the sky's credit. On a phone the dock is a strip down
// the right, and the card a sheet across the bottom. Nothing here draws the map (StarMap.tsx).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BracesIcon, EllipsisIcon, LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import { ApiCallsSheet, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { FullscreenButton, useViewport } from "#/components/apps/viewport/Viewport";
import {
  HelpButton,
  Notices,
  PanelSearch,
  type HelpItem,
  type Notice,
} from "#/components/apps/viewport/ViewportPanel";
import { containWheel } from "#/components/apps/viewport/wheel";
import { Button } from "#/components/ui/button";
import type { CloseUp } from "./CloseUp";
import type { FieldSample } from "./field/octree";
import type { FieldStatusStore } from "./field/status";
import { StarCard, type Measuring } from "./StarCard";
import type { StarInfo } from "./starInfo";
import { LY_PER_PC } from "./stars";
import { GLASS } from "./surface";

/**
 * Text straight on the map, with no glass behind it. A filter over all of it, not a text
 * shadow: each line's shadow would darken the line above.
 */
const ON_THE_SKY =
  "[filter:drop-shadow(0_0_2px_#000)_drop-shadow(0_0_5px_#000)_drop-shadow(0_0_10px_rgb(0_0_0/0.8))]";

export function GaiaInterface({
  q,
  onSearch,
  pending,
  star,
  closeUp,
  measuring,
  onClear,
  notices,
  caption,
  help,
  origin,
  calls,
}: {
  /** The search in the URL, if any. */
  q: string | undefined;
  onSearch: (query: string) => void;
  /** A search is under way. */
  pending: boolean;
  /** What's picked, and its portrait. */
  star: StarInfo | null;
  closeUp: CloseUp;
  measuring: Measuring;
  onClear: () => void;
  notices: Notice[];
  /** What the map holds, while nothing is picked. */
  caption: React.ReactNode;
  help: () => HelpItem[];
  origin: string;
  calls: ApiCall[];
}) {
  const { inspectorOpen, setInspectorOpen } = useViewport();
  // I hides the card; a new pick brings it back.
  const key = star?.key ?? null;
  useEffect(() => setInspectorOpen(true), [key, setInspectorOpen]);

  // A scroll over any of it scrolls that, or nothing: the pointer is in the app, so the page
  // stays put.
  const release = useRef<() => void>(undefined);
  const contain = useCallback((el: HTMLElement | null) => {
    release.current?.();
    release.current = el ? containWheel(el) : undefined;
  }, []);

  const card = star !== null && inspectorOpen;
  return (
    <div ref={contain} className="absolute inset-0">
      {/* The left column. Not positioned itself, so the card is measured against the frame. */}
      <div className="md:flex md:h-full md:w-88 lg:w-102 md:flex-col md:gap-3 md:p-3">
        <div className="pointer-events-auto max-md:absolute max-md:top-3 max-md:right-18 max-md:left-3 md:shrink-0">
          <PanelSearch
            to="/apps/gaia"
            q={q}
            onSearch={onSearch}
            pending={pending}
            placeholder="Star name or Gaia/HIP ID"
            label="Star or planet to fly to"
            submitLabel="Fly to it"
            className={cn(
              GLASS,
              "h-12 rounded-xl pr-1.5 dark:bg-[rgb(10_11_16/0.88)]",
              // 16px on a phone: under that, iOS zooms the page when the box takes the focus.
              "[&_input]:text-base md:[&_input]:text-[15px]",
              "[&_[data-align=inline-start]]:pl-4 [&_[data-slot=input-group-control]]:pl-2.5",
              "[&_button]:size-9 [&_button]:rounded-lg [&_button]:bg-transparent [&_button]:text-nebula-soft [&_button]:hover:bg-white/10 [&_button_svg]:size-5",
            )}
          />
        </div>
        {(notices.length > 0 || !card) && (
          <div className="flex flex-col gap-3 max-md:absolute max-md:top-18 max-md:right-18 max-md:left-3 md:shrink-0">
            {notices.length > 0 && (
              <div
                role="status"
                className={cn(
                  GLASS,
                  "pointer-events-auto flex flex-col gap-2 rounded-xl px-3.5 py-3 [&_p]:text-[13px] [&_p]:leading-snug",
                )}
              >
                <Notices notices={notices} />
              </div>
            )}
            {!card && <h1 className="sr-only">Gaia star map: the stars around the Sun in 3D</h1>}
            {star === null && caption}
          </div>
        )}
        {card && <StarCard star={star} closeUp={closeUp} measuring={measuring} onClear={onClear} />}
      </div>

      <div
        className={cn(
          GLASS,
          "pointer-events-auto absolute top-3 right-3 overflow-hidden rounded-xl",
        )}
      >
        <FullscreenButton className="size-11.5 rounded-none [&_svg]:size-5" />
      </div>

      {/* The dock in the middle of the foot, clear of the card, with the credit on its right. */}
      <div className="lg:absolute lg:inset-x-0 lg:bottom-0 lg:grid lg:grid-cols-[minmax(24rem,1fr)_auto_minmax(0,1fr)] lg:items-end lg:gap-3 lg:p-4">
        <Dock help={help} origin={origin} calls={calls} />
        <p
          className={cn(
            ON_THE_SKY,
            "pointer-events-none text-right text-xs leading-snug text-foreground/70 max-lg:absolute max-lg:right-4 max-lg:bottom-3 max-md:hidden lg:col-start-3",
          )}
        >
          Sky: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO
          <br />
          The Galaxy from outside is a model
        </p>
      </div>
    </div>
  );
}

/**
 * The map's tools: its own buttons (StarMap's ViewportControls), then the keys and gestures,
 * and the API calls. A row with its words on a wide screen, icons alone on a narrower one. On
 * a small one, a strip down the right with the ones used most, the rest under "More".
 */
function Dock({
  help,
  origin,
  calls,
}: {
  help: () => HelpItem[];
  origin: string;
  calls: ApiCall[];
}) {
  const { setControls } = useViewport();
  const [more, setMore] = useState(false);
  return (
    <div
      role="toolbar"
      aria-label="The map's tools"
      className={cn(
        GLASS,
        "pointer-events-auto flex rounded-2xl p-1",
        "max-lg:absolute max-lg:top-18 max-lg:right-3 max-lg:flex-col max-lg:rounded-xl max-lg:p-0.5",
        "lg:col-start-2 lg:items-center",
        "[&_button]:size-10.5 [&_button]:rounded-[10px] [&_button]:text-foreground/90 [&_button]:hover:bg-white/10 [&_button]:hover:text-foreground [&_button]:aria-expanded:bg-white/12 [&_button]:aria-pressed:bg-nebula/40 lg:[&_button]:size-11 [&_button_svg]:size-5",
        // Pinching and scrolling zoom a small screen.
        "max-lg:[&_[data-control=zoom]]:hidden",
        !more && "max-lg:[&_[data-control=hide]]:hidden",
        "lg:[&_[data-control=divider]]:mx-1.5 lg:[&_[data-control=divider]]:block lg:[&_[data-control=divider]]:h-6 lg:[&_[data-control=divider]]:w-px lg:[&_[data-control=divider]]:bg-white/15",
        // The words, where there's room for them beside the card and the credit.
        "xl:[&_[data-label]]:inline xl:[&_button:has([data-label])]:w-auto xl:[&_button:has([data-label])]:gap-2 xl:[&_button:has([data-label])]:px-3 xl:[&_button:has([data-label])]:font-semibold",
      )}
    >
      <div ref={setControls} role="group" aria-label="View" className="contents" />
      <span data-control="divider" aria-hidden="true" className="hidden" />
      <div className={cn("contents", !more && "max-lg:hidden")}>
        <HelpButton items={help()} offset={14} />
        <ApiCallsSheet
          origin={origin}
          calls={calls}
          trigger={
            <Button
              variant="ghost"
              size="icon"
              aria-label="API calls"
              title="The API calls behind this page"
            >
              <BracesIcon />
            </Button>
          }
        />
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label={more ? "Fewer tools" : "More tools"}
        aria-expanded={more}
        title={more ? "Fewer tools" : "More tools"}
        onClick={() => setMore(!more)}
        className="lg:hidden"
      >
        <EllipsisIcon />
      </Button>
    </div>
  );
}

/**
 * What the Gaia field holds and draws, while nothing is picked. Read from the status itself
 * (field/status.ts), so its updates re-render this alone, not the app. Straight on the sky,
 * and clicks go through it to the map.
 */
export function FieldCaption({
  status,
  sample,
}: {
  status: FieldStatusStore;
  /** Which stars the octree holds, once its index loads. */
  sample: FieldSample | null;
}) {
  const current = useSyncExternalStore(status.subscribe, status.get, () => null);
  if (current?.state !== "ready") {
    return (
      <Caption title="Stars measured by Gaia">
        <span className="flex items-center gap-2">
          <LoaderCircleIcon className="size-4 animate-spin" />
          Loading them
        </span>
      </Caption>
    );
  }
  const reach = sample?.maxDistancePc;
  return (
    <Caption title={`${current.total.toLocaleString("en-US")} stars`}>
      <span>
        {sample?.release ?? "Gaia"}
        {reach != null &&
          `, out to ${Math.round(reach * LY_PER_PC).toLocaleString("en-US")} light-years`}
        .
      </span>
      <span>
        {current.drawn.toLocaleString("en-US")} drawn now. <PickOne />
      </span>
    </Caption>
  );
}

/** What the map holds where the Gaia field isn't served: the nearby-stars catalogs' stars. */
export function NearbyCaption({
  stars,
  planets,
  within,
}: {
  stars: number;
  planets: number;
  within: string;
}) {
  return (
    <Caption title={`${stars.toLocaleString("en-US")} stars`}>
      <span>Within {within} of the Sun.</span>
      <span>
        {planets.toLocaleString("en-US")} with known planets. <PickOne />
      </span>
    </Caption>
  );
}

function Caption({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        ON_THE_SKY,
        "pointer-events-none flex flex-col px-1 text-sm leading-snug font-medium tabular-nums md:px-4 md:pt-1 md:text-[15px]",
      )}
    >
      <p className="pb-0.5 text-lg leading-tight font-semibold md:text-xl">{title}</p>
      {children}
    </div>
  );
}

/** What to do with them, by the screen's main pointer. */
function PickOne() {
  return (
    <>
      <span className="pointer-coarse:hidden">Click</span>
      <span className="hidden pointer-coarse:inline">Tap</span> one.
    </>
  );
}
