// A chart's keys (chartKeys.ts) joined to its canvas: when the cursor or the box is out, where
// the focus goes and comes back to, what a screen reader is told, and the hint on the chart.
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { LABEL_GLASS } from "#/components/ui/looks";
import { ChartKeys, type ChartRect, type ChartSpace, type Place } from "./chartKeys";

/** How long after the last arrow key a place is read out, so holding one down says only its end. */
const QUIET_MS = 300;

export interface ChartKeysOptions<P> {
  canvas: React.RefObject<HTMLCanvasElement | null>;
  /** The chart as it is drawn now. */
  space: () => ChartSpace;
  /** A box is being drawn: by the keys, once one of them is pressed. */
  brushing: boolean;
  onBrushing: (on: boolean) => void;
  /** The cursor is out. */
  picking: boolean;
  onPicking: (on: boolean) => void;
  /** The box selected now, by two corners: where a new one starts from. */
  selected: () => [Place, Place] | null;
  /** What's picked now, by its place: where the cursor starts. */
  picked: () => Place | null;
  /** What's drawn nearest a point on screen, however far: what Enter picks. */
  nearest: (sx: number, sy: number) => P | null;
  /** Shows what Enter would pick, as hovering it does. */
  onAim: (what: P | null) => void;
  onPick: (what: P) => void;
  /** Keeps a box, by its corners. */
  onBox: (a: Place, b: Place) => void;
  /** Draws again, after the cursor or the box moved. */
  redraw: () => void;
  /** In words: a place and what's nearest it, a box, and what was picked. */
  words: {
    at: (place: Place, nearest: P | null) => string;
    box: (a: Place, b: Place) => string;
    picked: (what: P) => string;
  };
}

/** What the keys are doing on the chart. */
export type Driving = "cursor" | "box" | null;

export function useChartKeys<P>(options: ChartKeysOptions<P>) {
  const latest = useRef(options);
  latest.current = options;
  const keys = useRef(new ChartKeys());
  const [driving, setDriving] = useState<Driving>(null);
  const [status, setStatus] = useState("");
  const [focused, setFocused] = useState(false);
  const timer = useRef(0);
  /** What had the focus before the chart took it, to give it back. */
  const opener = useRef<HTMLElement | null>(null);

  const say = useCallback((text: string, wait = 0) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus(text), wait);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** What the cursor would pick, shown as hovered. */
  const aim = useCallback(() => {
    const o = latest.current;
    if (!keys.current.cursor) return null;
    const what = o.nearest(...o.space().toScreen(...keys.current.cursor));
    o.onAim(what);
    return what;
  }, []);

  const tell = useCallback(
    (lead: string, wait: number) => {
      const { cursor, box } = keys.current;
      const { words } = latest.current;
      const text = cursor ? words.at(cursor, aim()) : box ? words.box(...box) : "";
      say(`${lead}${text}`, wait);
    },
    [aim, say],
  );

  const start = useCallback(
    (mode: "cursor" | "box") => {
      const o = latest.current;
      if (mode === "cursor") keys.current.startCursor(o.space(), o.picked());
      else keys.current.startBox(o.space(), o.selected());
      setDriving(mode);
      o.redraw();
      tell(
        mode === "cursor"
          ? "A cursor is on the chart. Arrow keys move it, Enter picks what's nearest, Escape stops. "
          : "A box is on the chart. Arrow keys move it, Shift and the arrow keys size it, Enter keeps it, Escape stops. ",
        0,
      );
    },
    [tell],
  );

  // Turned on, from the step's card or by a key, the chart takes the focus. A pointer that turned
  // the box on may go on to draw it, so the keys' box waits for the first key.
  const mode = options.brushing ? "box" : options.picking ? "cursor" : null;
  useEffect(() => {
    const el = latest.current.canvas.current;
    if (!el) return;
    if (!mode) {
      keys.current.stop();
      setDriving(null);
      latest.current.onAim(null);
      return;
    }
    const from = document.activeElement;
    if (from !== el) {
      opener.current = from instanceof HTMLElement && from !== document.body ? from : null;
      el.focus({ preventScroll: true });
    }
    if (mode === "cursor" || el.matches(":focus-visible")) start(mode);
    else say("Drag a box, click two opposite corners, or press an arrow key to place one.");
  }, [mode, start, say]);

  /** Puts the cursor or the box away, and the focus back where it was. */
  function finish(text: string) {
    const o = latest.current;
    keys.current.stop();
    o.onAim(null);
    if (o.brushing) o.onBrushing(false);
    if (o.picking) o.onPicking(false);
    say(text);
    const back = opener.current;
    opener.current = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
  }

  /** A key pressed on the chart. True where the keys' cursor or box took it. */
  function press(event: React.KeyboardEvent): boolean {
    const o = latest.current;
    const { key } = event;
    // The Enter that turned the tool on, still held down, isn't one for the chart.
    if (event.repeat && (key === "Enter" || key === " ")) return true;
    if (!mode) {
      if (key !== "Enter") return false;
      o.onPicking(true);
      return true;
    }
    if (!keys.current.cursor && !keys.current.box) {
      if (!key.startsWith("Arrow") && key !== "Enter") return false;
      start(mode);
      return true;
    }
    const result = keys.current.press(o.space(), key, event.shiftKey);
    if (result === "moved") {
      o.redraw();
      tell("", QUIET_MS);
    } else if (result === "kept") {
      const { box } = keys.current;
      const what = aim();
      if (box) {
        o.onBox(...box);
        finish(`Box kept. ${o.words.box(...box)}`);
      } else if (what) {
        o.onPick(what);
        finish(o.words.picked(what));
      }
    } else if (result === "cancelled") {
      finish("Stopped.");
    }
    return result !== null;
  }

  return {
    keys,
    driving,
    press,
    /** Leaves the chart to a pointer that has begun to draw on it. */
    release: () => {
      keys.current.stop();
      setDriving(null);
    },
    say,
    /** Read out as it changes; put it in a live region. */
    status,
    /** The chart has the focus and shows it: a keyboard is on it. */
    focused,
    focus: {
      onFocus: (event: React.FocusEvent<HTMLElement>) =>
        setFocused(event.currentTarget.matches(":focus-visible")),
      onBlur: () => setFocused(false),
    },
  };
}

/** A chart narrower than this is a phone's, or a window's zoomed in, CSS px. */
const SMALL = 420;

/**
 * What the keys do now, and what a pointer may do: at the chart's lower right corner, or on a
 * small chart at its upper right, where the fewest of its points lie (it takes two lines there).
 */
export function ChartHint({
  driving,
  brushing,
  focused,
  boxes = true,
  things,
  rect,
  width,
  height,
}: {
  driving: Driving;
  brushing: boolean;
  focused: boolean;
  /** The chart can have a box drawn on it. */
  boxes?: boolean;
  /** What the chart is of: "stars". */
  things: string;
  rect: ChartRect;
  /** The canvas, CSS pixels. */
  width: number;
  height: number;
}) {
  const small = rect.width < SMALL;
  const text =
    driving === "cursor"
      ? "Arrow keys move the cursor · + and − zoom · Enter picks · Esc stops"
      : driving === "box"
        ? "Arrow keys move the box · Shift + arrows size it · Enter keeps it · Esc stops"
        : brushing
          ? small
            ? "Drag a box, or tap two opposite corners"
            : `Drag a box around the ${things}, or click two opposite corners`
          : focused
            ? `Arrow keys move the chart · + and − zoom · Enter to pick${boxes ? " · B to draw a box" : ""}`
            : null;
  if (!text) return null;
  return (
    <p
      // The live region says it where it's news.
      aria-hidden="true"
      className={cn(
        LABEL_GLASS,
        "pointer-events-none absolute px-2 py-1 text-right text-xs text-foreground/85",
      )}
      style={{
        right: width - rect.left - rect.width + 8,
        ...(small ? { top: rect.top + 8 } : { bottom: height - rect.top - rect.height + 8 }),
        maxWidth: rect.width - 16,
      }}
    >
      {text}
    </p>
  );
}
