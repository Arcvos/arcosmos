// The Milky Way map's interface over its sky, put together from the parts the other apps' panels
// are (viewport/Interface.tsx, card.tsx, Dock.tsx). It differs in what it shows: the card is the
// picked star's alone, with its portrait across the top, and while nothing is picked a caption
// on the sky says what the map holds. Nothing here draws the map (StarMap.tsx).
import { useEffect, useSyncExternalStore } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import type { Measuring } from "#/components/apps/pick/MeasureBox";
import type { StarInfo } from "#/components/apps/pick/starInfo";
import { Dock, type HelpItem } from "#/components/apps/viewport/Dock";
import { Interface, MILKY_WAY_CREDIT } from "#/components/apps/viewport/Interface";
import { PanelSearch } from "#/components/apps/viewport/SearchBox";
import { GLASS, ON_THE_SKY } from "#/components/ui/looks";
import { useViewport } from "#/components/apps/viewport/Viewport";
import { Notices, type Notice } from "#/components/apps/viewport/ViewportPanel";
import type { CloseUp } from "./CloseUp";
import type { FieldSample } from "./field/octree";
import type { FieldStatusStore } from "./field/status";
import { StarCard } from "./StarCard";
import { LY_PER_PC } from "#/components/apps/nearby/space";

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
  const { cardOpen, setCardOpen } = useViewport();
  // I hides the card; a new pick brings it back.
  const key = star?.key ?? null;
  useEffect(() => setCardOpen(true), [key, setCardOpen]);

  const card = star !== null && cardOpen;
  return (
    <Interface
      search={
        <PanelSearch
          to="/apps/milky-way"
          q={q}
          onSearch={onSearch}
          pending={pending}
          placeholder="Star name or Gaia/HIP ID"
          label="Star or planet to fly to"
          submitLabel="Fly to it"
        />
      }
      dock={<Dock small="strip" compact help={help()} origin={origin} calls={calls} />}
      credit={MILKY_WAY_CREDIT}
    >
      {(notices.length > 0 || !card) && (
        <div className="flex flex-col gap-3 max-md:absolute max-md:top-18 max-md:right-18 max-md:left-3 md:shrink-0">
          {notices.length > 0 && (
            <div role="status" className={cn(GLASS, "pointer-events-auto rounded-xl px-3.5 py-3")}>
              <Notices notices={notices} />
            </div>
          )}
          {!card && <h1 className="sr-only">Milky Way map: the stars of our galaxy in 3D</h1>}
          {star === null && caption}
        </div>
      )}
      {card && <StarCard star={star} closeUp={closeUp} measuring={measuring} onClear={onClear} />}
    </Interface>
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
        "pointer-events-none flex flex-col px-1 text-sm leading-snug font-semibold tabular-nums md:px-4 md:pt-1 md:text-md",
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
