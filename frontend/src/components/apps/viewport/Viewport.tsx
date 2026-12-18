// The frame a visual app draws in, as a video player's theater mode: the full width of the
// screen, and its height below the site header but for a strip showing that the page goes on
// (on a phone, all of it below the header). The app's interface sits over it (Interface.tsx):
// the search, a card for the result and what's picked, and a dock of tools. Apps whose output
// is a picture (the neighborhood map, the object portrait, the orbit diagram) use it;
// everything else the app shows follows below it on the page (PageBody).
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2Icon, Minimize2Icon } from "lucide-react";
import { cn } from "cn";
import { Button } from "#/components/ui/button";
import { PortalContainer } from "#/components/ui/portal-container";
import { insetsOf, NO_INSETS, type Box, type Insets } from "./insets";

/**
 * How the frame fills the screen: the Fullscreen API where the browser has it for any
 * element, else (iPhone Safari, which has it only for video) by covering the window.
 */
type Fullscreen = "native" | "window" | null;

/** The search and the dock, which a visual beside the card keeps clear of. */
interface Reserved {
  top: HTMLElement | null;
  bottom: HTMLElement | null;
}

interface ViewportState {
  /** Inside a Viewport, rather than on a page with no visual (an inline panel). */
  inside: boolean;
  fullscreen: boolean;
  /** What the interface takes off each edge: center the visual in what's left. */
  insets: Insets;
  toggleFullscreen: () => void;
  /** Leaves full screen, and says whether it was. */
  exitFullscreen: () => boolean;
  /** Where ViewportControls go: the dock. */
  controls: HTMLElement | null;
  setControls: (el: HTMLElement | null) => void;
  /** The Viewport's `pick`, rendered: what's picked, for the card. Null for nothing. */
  pick: React.ReactNode;
  /** The card itself, measured for the insets. */
  setCard: (el: HTMLElement | null) => void;
  /** What else the insets keep clear of, for a visual beside the card, not under it. */
  setReserved: (reserved: Reserved | null) => void;
  /** The card shows, rather than being hidden to its bar. */
  cardOpen: boolean;
  setCardOpen: (open: boolean) => void;
  /** The interface can be hidden altogether (H): the Viewport is `hideable`. */
  hideable: boolean;
  /**
   * The interface is hidden, and the visual draws itself alone (a `hideable` Viewport; H
   * toggles it).
   */
  bare: boolean;
  setBare: (bare: boolean) => void;
}

const OUTSIDE: ViewportState = {
  inside: false,
  fullscreen: false,
  insets: NO_INSETS,
  toggleFullscreen: () => {},
  exitFullscreen: () => false,
  controls: null,
  setControls: () => {},
  pick: null,
  setCard: () => {},
  setReserved: () => {},
  cardOpen: true,
  setCardOpen: () => {},
  hideable: false,
  bare: false,
  setBare: () => {},
};

const ViewportContext = createContext<ViewportState>(OUTSIDE);

/** The viewport a visual is drawn in: whether it fills the screen, and its free area. */
export function useViewport() {
  return useContext(ViewportContext);
}

/**
 * A frame of another kind that a visual draws in, such as a lab's, which fills the window
 * (components/labs/shell/): what it gives the visuals through useViewport. The rest is as
 * outside a Viewport: no card, and a row for the visual's buttons (ViewportControls)
 * only where the frame gives one, as a lab's card does.
 */
export function ViewportScope({
  value,
  children,
}: {
  value: Pick<ViewportState, "fullscreen" | "insets" | "toggleFullscreen" | "exitFullscreen"> &
    Partial<Pick<ViewportState, "controls">>;
  children: React.ReactNode;
}) {
  return (
    <ViewportContext.Provider value={{ ...OUTSIDE, ...value, inside: true }}>
      {children}
    </ViewportContext.Provider>
  );
}

/** From this width the dock is along the foot, and the corner at the top right is free. */
const DOCKED = "(min-width: 64rem)";
/** Space kept between the visual and the search or the dock, px. */
const CLEAR = 8;

/** An element's box in the frame, by its layout: not by where an animation has got it to. */
function boxIn(frame: HTMLElement, el: HTMLElement): Box {
  let left = 0;
  let top = 0;
  for (let e: Element | null = el; e instanceof HTMLElement && e !== frame; e = e.offsetParent) {
    left += e.offsetLeft;
    top += e.offsetTop;
  }
  return { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
}

/**
 * The frame's size on the page: the whole screen below the header on a phone; else the full
 * width, and the height below the header less 4.5rem, where the page below begins to show.
 */
const FRAME =
  "h-[calc(100dvh-var(--header-height))] sm:h-[calc(100dvh-var(--header-height)-4.5rem)] sm:min-h-[520px] sm:border-b sm:border-border/60";

/** The page of a visual app: under the fixed site header. */
export function AppPage({ children }: { children: React.ReactNode }) {
  return <main className="pt-(--header-height) pb-24">{children}</main>;
}

/**
 * A visual app's page for a result with nothing to draw (a query that didn't resolve, an
 * object with no portrait): its panel, `inline`, at the top, then the result.
 */
export function PanelPage({
  panel,
  pending,
  children,
}: {
  panel: React.ReactNode;
  pending: boolean;
  children: React.ReactNode;
}) {
  return (
    <AppPage>
      <PageBody className="pt-6">
        {panel}
        <div
          className={cn(
            "flex flex-col gap-8 transition-opacity",
            pending && "pointer-events-none opacity-50",
          )}
        >
          {children}
        </div>
      </PageBody>
    </AppPage>
  );
}

/** What follows the viewport on the page, or, for a result with no visual, the page itself. */
export function PageBody({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("gutter mx-auto flex max-w-6xl flex-col gap-8 pt-8", className)}>
      {children}
    </div>
  );
}

/**
 * The frame. `children` is the visual: it fills the frame, under the interface, and should
 * center itself in the free area (`useViewport().insets`, or put it in a Stage). The frame
 * stays mounted while its parent does, so a new search can keep it full screen and the card
 * showing or hidden.
 */
export function Viewport({
  children,
  panel,
  pick,
  pending = false,
  hideable = false,
  ref,
}: {
  children: React.ReactNode;
  /**
   * The app's ViewportPanel. Or an interface put together from the same parts, as the Gaia
   * viewer's is (gaia/GaiaInterface.tsx), which then gives full screen a button, the visual's
   * buttons a row, and the box to measure for the insets. Required: no app is drawn without
   * the shared interface (scripts/check-apps.mjs).
   */
  panel: React.ReactNode;
  /**
   * What's picked on the visual, as PickSections, given whether the frame fills the screen. It
   * goes in the card, over the result.
   */
  pick?: (fullscreen: boolean) => React.ReactNode;
  /** A new result is loading: the visual dims until it arrives. */
  pending?: boolean;
  /**
   * The visual can be shown alone: H hides the interface, and the visual draws nothing but
   * itself while `useViewport().bare` is set. H or Escape brings it back.
   */
  hideable?: boolean;
  /** The frame's row on the page, to scroll it into view. */
  ref?: React.Ref<HTMLDivElement>;
}) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  // The frame as state too: while it fills the screen, menus and sheets portal into it.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const attachFrame = useCallback((el: HTMLDivElement | null) => {
    frameRef.current = el;
    setFrame(el);
  }, []);
  const [controls, setControls] = useState<HTMLElement | null>(null);
  const [card, setCard] = useState<HTMLElement | null>(null);
  const [reserved, setReserved] = useState<Reserved | null>(null);
  const [cardOpen, setCardOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState<Fullscreen>(null);
  const fullscreenRef = useRef<Fullscreen>(null);
  fullscreenRef.current = fullscreen;
  const [insets, setInsets] = useState<Insets>(NO_INSETS);
  const [bare, setBareState] = useState(false);
  const setBare = useCallback((next: boolean) => setBareState(hideable && next), [hideable]);

  // The free area: measured whenever the frame, the card or what's reserved changes size, as
  // when a star is picked or the screen turns, and when the card is hidden or brought back.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => {
      const docked = window.matchMedia(DOCKED).matches;
      const { top, bottom } = reserved ?? { top: null, bottom: null };
      const next = insetsOf(
        { width: frame.clientWidth, height: frame.clientHeight },
        cardOpen && card ? boxIn(frame, card) : null,
        {
          // The search spans a phone's frame, and the tools are beside it on a small screen.
          top: top && !docked ? boxIn(frame, top).bottom + CLEAR : 0,
          bottom: bottom && docked ? frame.clientHeight - boxIn(frame, bottom).top + CLEAR : 0,
        },
      );
      setInsets((prev) =>
        prev.top === next.top &&
        prev.right === next.right &&
        prev.bottom === next.bottom &&
        prev.left === next.left
          ? prev
          : next,
      );
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(frame);
    for (const el of [card, reserved?.top, reserved?.bottom]) if (el) resize.observe(el);
    return () => resize.disconnect();
  }, [card, cardOpen, reserved]);

  async function toggleFullscreen() {
    const frame = frameRef.current;
    if (!frame) return;
    if (fullscreenRef.current === "native") {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    if (fullscreenRef.current === "window") {
      setFullscreen(null);
      return;
    }
    if (document.fullscreenEnabled && frame.requestFullscreen) {
      try {
        await frame.requestFullscreen();
        setFullscreen("native");
        return;
      } catch {
        // Refused (an iframe without permission, say): cover the window instead.
      }
    }
    setFullscreen("window");
  }

  function exitFullscreen() {
    if (fullscreenRef.current === "native") void document.exitFullscreen().catch(() => {});
    else if (fullscreenRef.current === "window") setFullscreen(null);
    else return false;
    return true;
  }

  // Native fullscreen ends without us too: Escape, or the browser's own control.
  useEffect(() => {
    const onChange = () => {
      if (document.fullscreenElement !== frameRef.current && fullscreenRef.current === "native") {
        setFullscreen(null);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Covering the window: the frame goes to the top layer as a popover, above the fixed site
  // header, which no z-index inside the page can reach. The page behind mustn't scroll,
  // and Escape leaves wherever focus is.
  useEffect(() => {
    if (fullscreen !== "window") return;
    const frame = frameRef.current;
    if (frame && "showPopover" in frame) frame.showPopover();
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      // React removes the popover attribute on the way out, which also hides it.
      if (frame?.matches(":popover-open")) frame.hidePopover();
      root.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [fullscreen]);

  /**
   * F fills the screen, I hides the card and brings it back, and H hides the interface
   * (when `hideable`), from anywhere in the frame but a text field, a menu or a sheet.
   * Escape brings a hidden interface back.
   */
  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog]")) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "f") void toggleFullscreen();
    else if (key === "i" && panel && !bare) setCardOpen(!cardOpen);
    else if (key === "h" && hideable) setBare(!bare);
    else if (event.key === "Escape" && bare) setBare(false);
    else return;
    event.preventDefault();
  }

  const state: ViewportState = {
    inside: true,
    fullscreen: fullscreen !== null,
    insets,
    toggleFullscreen: () => void toggleFullscreen(),
    exitFullscreen,
    controls,
    setControls,
    pick: pick?.(fullscreen !== null) || null,
    setCard,
    setReserved,
    cardOpen,
    setCardOpen,
    hideable,
    bare,
    setBare,
  };

  return (
    <div ref={ref} className="scroll-mt-(--header-height)">
      <ViewportContext.Provider value={state}>
        <PortalContainer.Provider value={fullscreen !== null ? frame : null}>
          <div
            ref={attachFrame}
            popover={fullscreen === "window" ? "manual" : undefined}
            onKeyDown={onKeyDown}
            className={cn(
              "relative overflow-hidden bg-black",
              fullscreen === null && FRAME,
              // The Fullscreen API sizes the element itself. Covering the window takes this,
              // over a popover's own styles; the z-index serves browsers without popovers.
              fullscreen === "window" &&
                "fixed inset-0 z-100 m-0 h-dvh max-h-none w-full max-w-none border-0 p-0 text-foreground",
            )}
          >
            <div className={cn("absolute inset-0 transition-opacity", pending && "opacity-40")}>
              {children}
            </div>
            {/* The interface fades out while hidden, and can't be reached. */}
            <div
              inert={bare}
              className={cn(
                "pointer-events-none absolute inset-0 transition-opacity duration-300",
                bare && "opacity-0",
              )}
            >
              {panel}
            </div>
          </div>
        </PortalContainer.Provider>
      </ViewportContext.Provider>
    </div>
  );
}

/** Fills the screen with the frame, or leaves full screen. */
export function FullscreenButton({ className }: { className?: string }) {
  const { fullscreen, toggleFullscreen } = useViewport();
  return (
    <ViewportButton
      aria-label={fullscreen ? "Exit full screen" : "Full screen"}
      title={fullscreen ? "Exit full screen (Esc)" : "Full screen (F)"}
      onClick={toggleFullscreen}
      className={className}
    >
      {fullscreen ? <Minimize2Icon /> : <Maximize2Icon />}
    </ViewportButton>
  );
}

/** A button for the visual, in the dock (ViewportControls), with its word in a ButtonWord. */
export function ViewportButton({
  className,
  title,
  size = "icon",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size={size}
      title={title ?? props["aria-label"]}
      className={cn("text-foreground/85 hover:bg-muted/70 disabled:opacity-35", className)}
      {...props}
    />
  );
}

/** A button's word in the dock, which shows it where there's room; elsewhere, its icon alone. */
export function ButtonWord({ children }: { children: React.ReactNode }) {
  return (
    <span data-label="" className="hidden">
      {children}
    </span>
  );
}

/** Buttons for the visual (ViewportButtons), in the interface's dock. */
export function ViewportControls({ children }: { children: React.ReactNode }) {
  const { controls } = useViewport();
  return controls ? createPortal(children, controls) : null;
}

/**
 * The free area of the frame, as an element: a visual that just fills a box (a canvas, an
 * SVG) goes in one, and stays clear of the interface.
 */
export function Stage({ children, className }: { children: React.ReactNode; className?: string }) {
  const { insets } = useViewport();
  return (
    <div
      className={cn("absolute transition-[inset] duration-300", className)}
      style={{ top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left }}
    >
      {children}
    </div>
  );
}
