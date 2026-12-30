// The frame every lab runs in (the _lab layout route, routes/_lab.tsx): the whole window,
// with no site header or footer, the lab's drawing filling it and its interface floating
// over the drawing as cards, as the layout chosen on 2026-12-13 has it ("D: notes on the
// stars"). The pieces are this folder's components, placed by the page that runs the lab:
// the way out and full screen in the top corners (the layout's own), the steps, the step's
// card, notes on the drawing and a drawer of details (the page's).
//
// The frame measures the pieces. On a phone the steps and the card reserve the top and the
// bottom, and the drawing centers itself in what they leave (useViewport().insets, as in an
// app's Viewport); on a wider screen they float over it. Everywhere, a drawing can keep its
// own labels clear of them (useLabShell().chrome).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ViewportScope } from "#/components/apps/viewport/Viewport";
import { NO_INSETS, type Box, type Insets } from "#/components/apps/viewport/insets";

/** An edge of the frame that a piece takes off the drawing's free area. */
export type Edge = "top" | "bottom" | "right";

interface LabShell {
  /** Where the interface's pieces are, in the frame: a drawing keeps its labels clear of them. */
  chrome: Box[];
  /** Adds a piece to be measured, reserving an edge or none; gives back its removal. */
  register: (el: HTMLElement, reserve: Edge | null) => () => void;
  fullscreen: boolean;
  /** Whether the browser can fill the screen with the page; null until the page knows. */
  canFullscreen: boolean | null;
  toggleFullscreen: () => void;
}

const LabShellContext = createContext<LabShell>({
  chrome: [],
  register: () => () => {},
  fullscreen: false,
  canFullscreen: null,
  toggleFullscreen: () => {},
});

/** The lab's frame, as its pieces and drawing need it. */
export function useLabShell() {
  return useContext(LabShellContext);
}

/**
 * A piece of the lab's interface: measured by the frame, so the drawing keeps clear of it,
 * and taking `reserve` off the drawing's free area. Give the ref to the piece's element.
 */
export function useLabPiece(reserve: Edge | null = null) {
  const { register } = useContext(LabShellContext);
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => (el ? register(el, reserve) : undefined), [el, reserve, register]);
  return setEl;
}

/**
 * Tailwind's `md`: from this width the interface floats as cards; below it, a phone's, as in
 * a window snapped to half a laptop's screen, where cards would cover most of the drawing.
 */
const WIDE = "(min-width: 48rem)";

function onWidthChange(change: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

/**
 * `short` (styles.css): narrower than that, and low too, as a phone on its side or a laptop's
 * window zoomed to 200%. A card across the bottom would leave the drawing a sliver, so an
 * activity's stands at the right (LabCard).
 */
const SHORT = "(min-width: 34rem) and (max-width: 47.99rem) and (max-height: 32rem)";

function onShortChange(change: () => void) {
  const query = window.matchMedia(SHORT);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

/** Whether the window is `short`. False on the server and while hydrating. */
export function useShort() {
  return useSyncExternalStore(
    onShortChange,
    () => window.matchMedia(SHORT).matches,
    () => false,
  );
}

/**
 * A window with no room for a headline over a drawing (LabHeadline): a small phone's, or one
 * as low as a laptop's zoomed in. A lab with a headline puts its question in the side card
 * (LabActivity) there, or the two would cover each other.
 */
const CRAMPED = "(max-width: 47.99rem) and (max-height: 47.5rem), (max-height: 38.5rem)";

function onCrampedChange(change: () => void) {
  const query = window.matchMedia(CRAMPED);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

/** Whether the window has no room for a headline. False on the server and while hydrating. */
export function useCramped() {
  return useSyncExternalStore(
    onCrampedChange,
    () => window.matchMedia(CRAMPED).matches,
    () => false,
  );
}

/** Whether the screen is wider than a phone's. True on the server and while hydrating. */
export function useWide() {
  return useSyncExternalStore(
    onWidthChange,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

const sameBox = (a: Box, b: Box) =>
  a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;

/**
 * The window-filling frame: its children are the lab's drawing and the interface over it.
 * F fills the screen (the whole page, so menus and tooltips still show) while the drawing has
 * the focus, not from the card or a button: a letter said to a voice control, or typed by
 * mistake, does nothing there (WCAG 2.1.4).
 */
export function LabFrame({ children }: { children: React.ReactNode }) {
  const frameRef = useRef<HTMLElement | null>(null);
  const pieces = useRef(new Map<HTMLElement, Edge | null>());
  const observer = useRef<ResizeObserver | null>(null);
  const [layout, setLayout] = useState<{ insets: Insets; chrome: Box[] }>({
    insets: NO_INSETS,
    chrome: [],
  });

  const measure = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const f = frame.getBoundingClientRect();
    const insets = { ...NO_INSETS };
    const chrome: Box[] = [];
    for (const [el, edge] of pieces.current) {
      const r = el.getBoundingClientRect();
      // A piece hidden at this size (display: none) takes nothing.
      if (r.width === 0 || r.height === 0) continue;
      const box = {
        left: Math.round(r.left - f.left),
        top: Math.round(r.top - f.top),
        right: Math.round(r.right - f.left),
        bottom: Math.round(r.bottom - f.top),
      };
      chrome.push(box);
      if (edge === "top") insets.top = Math.max(insets.top, box.bottom);
      if (edge === "right") insets.right = Math.max(insets.right, Math.round(f.width) - box.left);
      if (edge === "bottom")
        insets.bottom = Math.max(insets.bottom, Math.round(f.height) - box.top);
    }
    setLayout((prev) =>
      prev.insets.top === insets.top &&
      prev.insets.bottom === insets.bottom &&
      prev.insets.right === insets.right &&
      prev.chrome.length === chrome.length &&
      prev.chrome.every((box, i) => sameBox(box, chrome[i]))
        ? prev
        : { insets, chrome },
    );
  }, []);

  // Pieces register before the frame's own effects run (a child's run first), so the
  // observer is made by whichever needs it first.
  const observe = useCallback(() => {
    observer.current ??= new ResizeObserver(() => measure());
    return observer.current;
  }, [measure]);

  const register = useCallback(
    (el: HTMLElement, reserve: Edge | null) => {
      pieces.current.set(el, reserve);
      observe().observe(el);
      measure();
      return () => {
        pieces.current.delete(el);
        observer.current?.unobserve(el);
        measure();
      };
    },
    [measure, observe],
  );

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const resize = observe();
    resize.observe(frame);
    return () => {
      resize.disconnect();
      observer.current = null;
    };
  }, [observe]);

  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState<boolean | null>(null);
  useEffect(() => {
    // iPhone's Safari fills the screen only with a video: there, no button.
    setCanFullscreen(document.fullscreenEnabled && "requestFullscreen" in document.documentElement);
    const onChange = () => setFullscreen(document.fullscreenElement !== null);
    onChange();
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen().catch(() => {});
  }, []);
  const exitFullscreen = useCallback(() => {
    if (!document.fullscreenElement) return false;
    void document.exitFullscreen().catch(() => {});
    return true;
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (!target.closest("canvas, svg, [role=application], [role=img]")) return;
    if (event.key.toLowerCase() !== "f" || !canFullscreen) return;
    toggleFullscreen();
    event.preventDefault();
  }

  const shell = useMemo(
    (): LabShell => ({
      chrome: layout.chrome,
      register,
      fullscreen,
      canFullscreen,
      toggleFullscreen,
    }),
    [layout.chrome, register, fullscreen, canFullscreen, toggleFullscreen],
  );

  return (
    <ViewportScope value={{ fullscreen, insets: layout.insets, toggleFullscreen, exitFullscreen }}>
      <LabShellContext.Provider value={shell}>
        <main
          ref={frameRef}
          onKeyDown={onKeyDown}
          // Zoomed in far, or in a very short window, the page scrolls rather than hold the
          // card's words in a slit.
          // --lab-side: what the top corners hold (the way out, with the lab's name from xl,
          // and full screen), kept clear by steps across the middle. --lab-exit: how wide the
          // way out and the name may be, up to the steps (LabSteps' `place`).
          className="relative h-dvh min-h-[22rem] w-full overflow-hidden overscroll-none bg-[radial-gradient(80%_70%_at_50%_45%,#0d0b1f,#030309_70%)] text-foreground [--lab-side:8.5rem] [--lab-exit:calc(max(var(--lab-side),50%-22.5rem)-1.5rem)] xl:[--lab-side:21rem] has-[nav[data-place=right]]:[--lab-exit:calc(100%-40rem)]"
        >
          {children}
        </main>
      </LabShellContext.Provider>
    </ViewportScope>
  );
}
