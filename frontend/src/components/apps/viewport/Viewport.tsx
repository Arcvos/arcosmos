// The frame a visual app draws in, as a video player's theater mode: the full width of the
// screen, and its height below the site header but for a strip showing that the page goes on
// (on a phone, all of it below the header). The app's inspector sits over it: a panel down
// its left (on a phone, a sheet across its bottom) holding the search, the result, the app's
// controls and what's picked, that slides away and back. Apps whose output is a picture
// (the neighborhood map, the object portrait, the orbit diagram) use it; everything else the
// app shows follows below it on the page (PageBody).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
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
  /** Inside a Viewport, rather than on a page with no visual (an inline panel). */
  inside: boolean;
  fullscreen: boolean;
  /** The part of the frame the inspector leaves free: center the visual there. */
  insets: Insets;
  toggleFullscreen: () => void;
  /** Leaves full screen, and says whether it was. */
  exitFullscreen: () => boolean;
  /** Where ViewportControls go: a row of the inspector. */
  controls: HTMLElement | null;
  setControls: (el: HTMLElement | null) => void;
  /** The Viewport's `bottom`, rendered: what's picked, for the inspector's last section. */
  selection: React.ReactNode;
  /** The inspector itself, measured for the insets. */
  setInspector: (el: HTMLElement | null) => void;
  /** The inspector is open, not slid away to its tab. */
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean) => void;
  /**
   * The inspector hasn't been slid yet, and starts closed on a phone only (`closedOnPhone`).
   * Until it is slid, CSS shows it open or closed by the screen's width, so the server's
   * page starts right on a phone too, before the script knows the screen.
   */
  inspectorByScreen: boolean;
  /** The interface can be hidden altogether (H): the Viewport is `hideable`. */
  hideable: boolean;
  /**
   * The interface is hidden: no inspector, and the visual draws itself alone (a `hideable`
   * Viewport; H toggles it).
   */
  bare: boolean;
  setBare: (bare: boolean) => void;
  /** Full screen sits in the frame's top right corner, so the inspector has none of its own. */
  fullscreenCorner: boolean;
}

const OUTSIDE: ViewportState = {
  inside: false,
  fullscreen: false,
  insets: NO_INSETS,
  toggleFullscreen: () => {},
  exitFullscreen: () => false,
  controls: null,
  setControls: () => {},
  selection: null,
  setInspector: () => {},
  inspectorOpen: true,
  setInspectorOpen: () => {},
  inspectorByScreen: false,
  hideable: false,
  bare: false,
  setBare: () => {},
  fullscreenCorner: false,
};

const ViewportContext = createContext<ViewportState>(OUTSIDE);

/** The viewport a visual is drawn in: whether it fills the screen, and its free area. */
export function useViewport() {
  return useContext(ViewportContext);
}

/**
 * A frame of another kind that a visual draws in, such as a lab's, which fills the window
 * (components/labs/shell/): what it gives the visuals through useViewport. The rest is as
 * outside a Viewport: no inspector, and a row for the visual's buttons (ViewportControls)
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

/**
 * The frame's size on the page: the whole screen below the header on a phone; else the full
 * width, and the height below the header less 4.5rem, where the page below begins to show.
 */
const FRAME =
  "h-[calc(100dvh-var(--header-height))] sm:h-[calc(100dvh-var(--header-height)-4.5rem)] sm:min-h-[520px] sm:border-b sm:border-border/60";

/**
 * Tailwind's `sm`: from this width the inspector is a column down the frame's left, and
 * below it a sheet across its bottom (a phone).
 */
const WIDE = "(min-width: 40rem)";

function onWidthChange(change: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

/** The screen is phone-sized (below `sm`). False on the server and while hydrating. */
function usePhone() {
  return useSyncExternalStore(
    onWidthChange,
    () => !window.matchMedia(WIDE).matches,
    () => false,
  );
}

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
 * The frame. `children` is the visual: it fills the frame, under the inspector, and should
 * center itself in the free area (`useViewport().insets`, or put it in a Stage). The frame
 * stays mounted while its parent does, so a new search can keep it full screen and the
 * inspector open or slid away.
 */
export function Viewport({
  children,
  panel,
  bottom,
  pending = false,
  hideable = false,
  fullscreenCorner = false,
  closedOnPhone = false,
  ref,
}: {
  children: React.ReactNode;
  /** The app's ViewportPanel: the inspector. */
  panel?: React.ReactNode;
  /**
   * Given whether the frame fills the screen: what's picked, or what the drawing shows. It
   * goes in the inspector's last section.
   */
  bottom?: (fullscreen: boolean) => React.ReactNode;
  /** A new result is loading: the visual dims until it arrives. */
  pending?: boolean;
  /**
   * The visual can be shown alone: H hides the inspector, and the visual draws nothing but
   * itself while `useViewport().bare` is set. H or Escape brings it back.
   */
  hideable?: boolean;
  /**
   * Full screen sits alone in the frame's top right corner, where a video player has it,
   * rather than in the inspector's footer and its tab. It hides with the interface (H).
   */
  fullscreenCorner?: boolean;
  /**
   * On a phone the inspector starts slid away to its tab, where as a sheet it would cover
   * much of the visual at first sight. A wider screen starts with it open.
   */
  closedOnPhone?: boolean;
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
  const [inspector, setInspector] = useState<HTMLElement | null>(null);
  // Whether someone has slid the inspector open or closed; until then it is open, but on a
  // phone closed when `closedOnPhone`.
  const [inspectorChoice, setInspectorChoice] = useState<boolean | null>(null);
  const phone = usePhone();
  const inspectorByScreen = closedOnPhone && inspectorChoice === null;
  const inspectorOpen = inspectorChoice ?? !(closedOnPhone && phone);
  const [fullscreen, setFullscreen] = useState<Fullscreen>(null);
  const fullscreenRef = useRef<Fullscreen>(null);
  fullscreenRef.current = fullscreen;
  const [insets, setInsets] = useState<Insets>(NO_INSETS);
  const [bare, setBareState] = useState(false);
  const setBare = useCallback((next: boolean) => setBareState(hideable && next), [hideable]);

  // The free area: measured whenever the frame or the inspector changes size, as when a
  // star is picked or the screen turns, and when the inspector slides away or back. Its
  // layout box is measured, not where its slide has got to, so the visual moves at once.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => {
      const open = inspectorOpen ? inspector : null;
      const next = insetsOf(
        { width: frame.clientWidth, height: frame.clientHeight },
        open
          ? {
              left: open.offsetLeft,
              top: open.offsetTop,
              right: open.offsetLeft + open.offsetWidth,
              bottom: open.offsetTop + open.offsetHeight,
            }
          : null,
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
    if (inspector) resize.observe(inspector);
    return () => resize.disconnect();
  }, [inspector, inspectorOpen]);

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
   * F fills the screen, I slides the inspector away and back, and H hides the interface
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
    else if (key === "i" && panel && !bare) setInspectorChoice(!inspectorOpen);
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
    selection: bottom?.(fullscreen !== null) ?? null,
    setInspector,
    inspectorOpen,
    setInspectorOpen: setInspectorChoice,
    inspectorByScreen,
    hideable,
    bare,
    setBare,
    fullscreenCorner: Boolean(panel) && fullscreenCorner,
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
            {/* The interface fades out while hidden, and can't be reached. */}
            <div
              inert={bare}
              className={cn(
                "pointer-events-none absolute inset-0 transition-opacity duration-300",
                bare && "opacity-0",
              )}
            >
              {panel}
              {/* Without an inspector, full screen has the corner; with one, if asked. */}
              {(!panel || fullscreenCorner) && (
                <div
                  className={cn(
                    SURFACE,
                    "pointer-events-auto absolute top-3 right-3 overflow-hidden rounded-lg",
                  )}
                >
                  <FullscreenButton />
                </div>
              )}
            </div>
          </div>
        </PortalContainer.Provider>
      </ViewportContext.Provider>
    </div>
  );
}

/** Fills the screen with the frame, or leaves full screen. */
export function FullscreenButton({
  size,
  className,
}: {
  size?: "icon" | "icon-sm" | "icon-lg";
  className?: string;
}) {
  const { fullscreen, toggleFullscreen } = useViewport();
  return (
    <ViewportButton
      size={size}
      aria-label={fullscreen ? "Exit full screen" : "Full screen"}
      title={fullscreen ? "Exit full screen (Esc)" : "Full screen (F)"}
      onClick={toggleFullscreen}
      className={className}
    >
      {fullscreen ? <Minimize2Icon /> : <Maximize2Icon />}
    </ViewportButton>
  );
}

/** A button for the visual, in the inspector's row of them (ViewportControls). */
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

/** Buttons for the visual (ViewportButtons), in a row of the inspector under the app's controls. */
export function ViewportControls({ children }: { children: React.ReactNode }) {
  const { controls } = useViewport();
  return controls ? createPortal(children, controls) : null;
}

/**
 * The free area of the frame, as an element: a visual that just fills a box (a canvas, an
 * SVG) goes in one, and stays clear of the inspector.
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
