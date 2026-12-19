// Where an app's interface goes over its visual, the same in every app: the search at the top
// left with the card under it, full screen alone in the top right corner, and the tools in a
// dock along the foot. On a phone the search spans the top, the card is a sheet across the
// bottom, and the tools are at the right. Nothing else floats over the visual but its labels.
import { useCallback, useRef } from "react";
import { cn } from "cn";
import { GLASS, ON_THE_SKY } from "#/components/ui/looks";
import { FullscreenButton } from "./Viewport";
import { containWheel } from "./wheel";

/** The credit of Gaia's map of the sky, for an app that draws the Milky Way behind its stars. */
export const MILKY_WAY_CREDIT = (
  <>
    Sky: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO
    <br />
    The Galaxy from outside is a model
  </>
);

function Credit({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        ON_THE_SKY,
        "pointer-events-none text-right text-xs leading-snug text-muted-foreground max-md:hidden",
        className,
      )}
    >
      {children}
    </p>
  );
}

export function Interface({
  search,
  dock,
  credit,
  beside = false,
  children,
}: {
  /** Given the room the search has beside the tools on a phone. */
  search: React.ReactNode;
  /** The Dock, `menu` on a small screen where `beside` is given, else a `strip`. */
  dock: React.ReactNode;
  /** Words at the bottom right, on the visual itself: a sky's license. Not on a phone. */
  credit?: React.ReactNode;
  /**
   * The visual sits beside the card, not under it, so the dock is centered in what the card
   * leaves: "card" while one shows, "bar" while it's hidden. Else the visual fills the frame,
   * and the dock is centered on that.
   */
  beside?: "card" | "bar" | false;
  /** The left column, under the search: the card, what it says while there's none. */
  children: React.ReactNode;
}) {
  // A scroll over any of it scrolls that, or nothing: the pointer is in the app, so the page
  // stays put.
  const release = useRef<() => void>(undefined);
  const contain = useCallback((el: HTMLElement | null) => {
    release.current?.();
    release.current = el ? containWheel(el) : undefined;
  }, []);
  return (
    // Named for the scripts that draw an app without its interface (build-share-images.mjs).
    <div ref={contain} data-interface className="absolute inset-0">
      {/* The left column. Not positioned itself, so the card is measured against the frame. */}
      <div className="md:flex md:h-full md:w-88 lg:w-102 md:flex-col md:gap-3 md:p-3">
        <div
          className={cn(
            "pointer-events-auto max-md:absolute max-md:top-3 max-md:left-3 md:shrink-0",
            beside ? "max-md:right-31" : "max-md:right-18",
          )}
        >
          {search}
        </div>
        {children}
      </div>

      <div
        className={cn(
          GLASS,
          "pointer-events-auto absolute top-3 right-3 overflow-hidden rounded-xl",
        )}
      >
        <FullscreenButton className="size-11.5 rounded-none [&_svg]:size-4" />
      </div>

      {beside ? (
        <div
          className={cn(
            "lg:absolute lg:right-0 lg:bottom-0 lg:flex lg:justify-center lg:p-4 lg:transition-[left] lg:duration-300 motion-reduce:transition-none",
            beside === "card" ? "lg:left-102" : "lg:left-0",
          )}
        >
          {dock}
          {credit && <Credit className="absolute right-4 bottom-4">{credit}</Credit>}
        </div>
      ) : (
        // In the middle of the foot, clear of the card, with the credit on its right.
        <div className="lg:absolute lg:inset-x-0 lg:bottom-0 lg:grid lg:grid-cols-[minmax(24rem,1fr)_auto_minmax(0,1fr)] lg:items-end lg:gap-3 lg:p-4">
          <span className="max-lg:hidden" />
          {dock}
          {credit && (
            <Credit className="max-lg:absolute max-lg:right-4 max-lg:bottom-3">{credit}</Credit>
          )}
        </div>
      )}
    </div>
  );
}
