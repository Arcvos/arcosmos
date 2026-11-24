// The frame a visual app draws in: most of the viewport (on a phone, all of it below the
// site header), with the app's panel over its top, a panel over its bottom, a column of
// controls at its right, and a button to fill the screen. Apps whose output is a picture
// (the neighborhood map, the object portrait, the orbit diagram) use it; everything else
// the app shows follows below it on the page (PageBody).
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2Icon, Minimize2Icon } from "lucide-react";
import { cn } from "cn";
import { Button } from "#/components/ui/button";
import { PortalContainer } from "#/components/ui/portal-container";
import { insetsOf, NO_INSETS, type Insets } from "./insets";
import { SURFACE } from "./overlay";

/**
 * How the frame fills the screen: the Fullscreen API where the browser has it for any
 * element, else (iPhone Safari, which has it only for video) by covering the window.
 */
type Fullscreen = "native" | "window" | null;

interface ViewportState {
  fullscreen: boolean;
  /** The part of the frame the panels and controls leave free: center the visual there. */
  insets: Insets;
  toggleFullscreen: () => void;
  /** Leaves full screen, and says whether it was. */
  exitFullscreen: () => boolean;
  /** Where ViewportControls go: the column under the full-screen button. */
  controls: HTMLElement | null;
  /**
   * The interface is hidden: no panels or controls, and the visual draws itself alone (a
   * `hideable` Viewport; H toggles it).
   */
  bare: boolean;
  setBare: (bare: boolean) => void;
}

const ViewportContext = createContext<ViewportState>({
  fullscreen: false,
  insets: NO_INSETS,
  toggleFullscreen: () => {},
  exitFullscreen: () => false,
  controls: null,
  bare: false,
  setBare: () => {},
});

/** The viewport a visual is drawn in: whether it fills the screen, and its free area. */
export function useViewport() {
  return useContext(ViewportContext);
}

/** The frame's size on the page: the whole screen below the header on a phone, else 80% of it. */
const FRAME =
  "h-[calc(100dvh-var(--header-height))] sm:h-[80dvh] sm:min-h-[520px] sm:rounded-2xl sm:border sm:border-border/60";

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
 * The frame. `children` is the visual: it fills the frame, under the panels, and should
 * center itself in the free area (`useViewport().insets`, or put it in a Stage). The frame
 * stays mounted while its parent does, so a new search can keep it full screen.
 */
export function Viewport({
  children,
  panel,
  bottom,
  pending = false,
  hideable = false,
  ref,
}: {
  children: React.ReactNode;
  /** Over the top left: the app's ViewportPanel. */
  panel?: React.ReactNode;
  /** Over the bottom left, given whether the frame fills the screen: what's picked. */
  bottom?: (fullscreen: boolean) => React.ReactNode;
  /** A new result is loading: the visual dims until it arrives. */
  pending?: boolean;
  /**
   * The visual can be shown alone: H hides the panels and controls, and the visual draws
   * nothing but itself while `useViewport().bare` is set. H or Escape brings them back.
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
  const topSlot = useRef<HTMLDivElement>(null);
  const bottomSlot = useRef<HTMLDivElement>(null);
  const controlsColumn = useRef<HTMLDivElement>(null);
  const [controls, setControls] = useState<HTMLElement | null>(null);
  const [fullscreen, setFullscreen] = useState<Fullscreen>(null);
  const fullscreenRef = useRef<Fullscreen>(null);
  fullscreenRef.current = fullscreen;
  const [insets, setInsets] = useState<Insets>(NO_INSETS);
  const [bare, setBareState] = useState(false);
  const setBare = useCallback((next: boolean) => setBareState(hideable && next), [hideable]);

  // The free area: measured whenever the frame or a panel changes size, as when the
  // panel hides, a star is picked, or the screen turns.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const boxOf = (el: Element | null | undefined) => el?.getBoundingClientRect() ?? null;
    const measure = () => {
      const next = insetsOf(
        frame.getBoundingClientRect(),
        {
          top: boxOf(topSlot.current?.firstElementChild),
          bottom: boxOf(bottomSlot.current?.firstElementChild),
        },
        boxOf(controlsColumn.current),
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
    for (const el of [frame, topSlot.current, bottomSlot.current, controlsColumn.current]) {
      if (el) resize.observe(el);
    }
    return () => resize.disconnect();
  }, []);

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
   * F fills the screen and H hides the interface (when `hideable`), from anywhere in the
   * frame but a text field, a menu or a sheet. Escape brings a hidden interface back.
   */
  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog]")) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "f") void toggleFullscreen();
    else if (key === "h" && hideable) setBare(!bare);
    else if (event.key === "Escape" && bare) setBare(false);
    else return;
    event.preventDefault();
  }

  const state: ViewportState = {
    fullscreen: fullscreen !== null,
    insets,
    toggleFullscreen: () => void toggleFullscreen(),
    exitFullscreen,
    controls,
    bare,
    setBare,
  };
  /** The panels and controls fade out while the interface is hidden, and can't be reached. */
  const hidden = bare && "pointer-events-none opacity-0";

  return (
    <div
      ref={ref}
      className="mx-auto max-w-[1600px] scroll-mt-(--header-height) sm:px-4 sm:pt-3 lg:px-6"
    >
      <ViewportContext.Provider value={state}>
        <PortalContainer.Provider value={fullscreen !== null ? frame : null}>
          <div
            ref={attachFrame}
            popover={fullscreen === "window" ? "manual" : undefined}
            onKeyDown={onKeyDown}
            className={cn(
              "relative overflow-hidden bg-[radial-gradient(80%_70%_at_50%_45%,#0d0b1f,#030309_70%)]",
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
            {/* The panels leave room on the right for the controls. */}
            <div
              inert={bare}
              className={cn(
                "pointer-events-none absolute inset-0 flex flex-col justify-between gap-3 p-2 pr-12 transition-opacity duration-300 sm:p-4 sm:pr-16",
                hidden,
              )}
            >
              <div ref={topSlot} className="flex min-h-0 flex-col items-start">
                {panel}
              </div>
              <div ref={bottomSlot} className="flex min-h-0 flex-col items-start">
                {bottom?.(fullscreen !== null)}
              </div>
            </div>
            <div
              ref={controlsColumn}
              inert={bare}
              className={cn(
                "absolute top-2 right-2 flex flex-col gap-2 transition-opacity duration-300 sm:top-4 sm:right-4",
                hidden,
              )}
            >
              <div className={cn(SURFACE, "flex flex-col overflow-hidden rounded-lg")}>
                <ViewportButton
                  aria-label={fullscreen ? "Exit full screen" : "Full screen"}
                  title={fullscreen ? "Exit full screen (Esc)" : "Full screen (F)"}
                  onClick={() => void toggleFullscreen()}
                >
                  {fullscreen ? <Minimize2Icon /> : <Maximize2Icon />}
                </ViewportButton>
              </div>
              {/* Hidden while no visual puts a button in it. */}
              <div
                ref={setControls}
                className={cn(
                  SURFACE,
                  "flex flex-col divide-y divide-border/60 overflow-hidden rounded-lg empty:hidden",
                )}
              />
            </div>
          </div>
        </PortalContainer.Provider>
      </ViewportContext.Provider>
    </div>
  );
}

/** A button in the frame's control column. Several in ViewportControls join into one group. */
export function ViewportButton({ className, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn(
        "rounded-none text-foreground/85 hover:bg-muted/70 disabled:opacity-35",
        className,
      )}
      {...props}
    />
  );
}

/** Buttons for the visual (ViewportButtons), in the frame's control column under the full-screen button. */
export function ViewportControls({ children }: { children: React.ReactNode }) {
  const { controls } = useViewport();
  return controls ? createPortal(children, controls) : null;
}

/**
 * The free area of the frame, as an element: a visual that just fills a box (a canvas, an
 * SVG) goes in one, and stays clear of the panels.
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
