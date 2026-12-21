import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import type { BodyLook, ChainRun } from "#/components/apps/portrait/renderer";
import { NO_INSETS, type Box } from "#/components/apps/viewport/insets";
import { ON_THE_SKY } from "#/components/ui/looks";
import { freeRemoved, prefersReducedMotion } from "#/lib/canvas";
import {
  atAGlance,
  distanceAt,
  openBand,
  rowAt,
  scaleFor,
  tallest,
  viewOf,
  widthAt,
  type Disk,
  type MeasuredStar,
  type RowSpace,
} from "./model";
import { hasErrors, isMoved, type Show } from "./rows";

/** A star as the drawing names and draws it. */
export interface DrawnStar extends MeasuredStar {
  name: string;
  look: BodyLook;
  /** How wide it really is: "25.4 Suns wide". Given only where the row shows sizes. */
  size: string;
  /** Each value with its uncertainty, for a row that gives them: "42.49 ± 0.06 mas". */
  withErrors: { width: string; distance: string; size: string };
  /** Its true width's error over the width: how far the widths it may have lie from it. */
  spread: number;
  /** Each value in full with where it comes from: its label's title. */
  widthSource: string;
  distanceSource: string;
  sizeSource: string;
  /** How far it is from the ecliptic, for a row that shows it: "5.5°", and in full. */
  ecliptic: string;
  eclipticSource: string;
}

/** How long the stars take to move to one distance, or back, in milliseconds. */
const MOVE_MS = 4500;

/** How long a star takes to leave the row, and one to come in once the others are leaving. */
const LEAVE_MS = 400;
const ENTER_MS = 700;
const ENTER_AFTER_MS = 300;

/** How long a star that stays takes to its new place. */
const SLIDE_MS = 900;

/**
 * How fast the row settles on a new scale and height, as the words over it change: the time, in
 * milliseconds, in which it covers two thirds of what's left.
 */
const SETTLE_MS = 160;

/** A star drawn narrower than this, in CSS pixels, is ringed; wider than the second, not at all. */
const RING_FULL = 6;
const RING_GONE = 12;

/**
 * The room around the row and under it, in CSS pixels, and its labels' text sizes, which that
 * room is for: on a phone, a laptop, and a large screen.
 */
const ROOM = {
  phone: { side: 8, gap: 6, slot: 84, labels: 92, pad: 12, name: "text-sm", values: "text-xs" },
  wide: {
    side: 40,
    gap: 32,
    slot: 160,
    labels: 106,
    pad: 16,
    name: "text-xl",
    values: "text-base",
  },
  large: {
    side: 64,
    gap: 48,
    slot: 200,
    labels: 130,
    pad: 28,
    name: "text-2xl",
    values: "text-xl",
  },
};

/** A frame at least this size, in CSS pixels, has the large labels. */
const LARGE = { width: 1792, height: 900 };

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** A number on its way from one value to another: there at once when `ms` is 0. */
interface Tween {
  from: number;
  to: number;
  start: number;
  ms: number;
}

const at = (value: number): Tween => ({ from: value, to: value, start: 0, ms: 0 });

function progress({ start, ms }: Tween, now: number) {
  return ms === 0 ? 1 : Math.min(1, Math.max(0, (now - start) / ms));
}

const valueOf = (tween: Tween, now: number) =>
  tween.from + (tween.to - tween.from) * ease(progress(tween, now));

/** Where a star is on its way to: how far moved, how much of it shows, and its slide along the row. */
interface Motion {
  moved: Tween;
  alpha: Tween;
  /** From 0, at `from` (its place before the row changed), to 1, its place in the row now. */
  slide: Tween;
  from: number;
  /** As it was last drawn: where it stays as it leaves. */
  disk: Disk;
}

/**
 * Stars in a row, standing on one line, as wide as they look from Earth, drawn by the scale
 * instrument's renderer. When they're shown at one distance, every star travels to it (`same`, in
 * light-years), the labels counting its distance and its width as it goes, and the scale
 * staying as it is. A new row fades its stars in, where they'd stand, as the others fade out.
 *
 * A star too small to see is ringed. One shown with the widths its uncertainty allows has them
 * drawn around it. Without WebGL2 each star is an outline of its own width. With reduced motion
 * everything is where it's going at once.
 */
export function StarsCanvas({
  stars,
  row,
  moves,
  show,
  same,
  onTravel,
  traveling,
  wide,
  seed,
  avoid,
  quiet,
  label,
  onStep,
}: {
  /** Every star the instrument has. */
  stars: DrawnStar[];
  /** The stars in the row, by their places in `stars`. */
  row: number[];
  /** Whether the row is ever moved to one distance, so its scale leaves room for that. */
  moves: boolean;
  show: Show;
  same: number;
  /** Told when the row's stars set out for another distance, and when they've arrived. */
  onTravel: (traveling: boolean) => void;
  /** What it was last told. Sizes are given only once they've arrived. */
  traveling: boolean;
  wide: boolean;
  seed: number;
  /** The lab's pieces, which the row is drawn between (useLabShell().chrome). */
  avoid: Box[];
  /** Drawn faintly, behind a card that covers it. */
  quiet: boolean;
  /** What the drawing shows, for a screen reader. */
  label: string;
  /** The arrow keys, over the drawing. */
  onStep: (by: number) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const run = useRef<ChainRun | null>(null);
  const labelEls = useRef<(HTMLLIElement | null)[]>([]);
  const widthEls = useRef<(HTMLSpanElement | null)[]>([]);
  const distanceEls = useRef<(HTMLSpanElement | null)[]>([]);
  const ringEls = useRef<(HTMLSpanElement | null)[]>([]);
  const rangeEls = useRef<(HTMLSpanElement | null)[]>([]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // "flat" once the device turns out to have nothing to draw the stars with.
  const [drawing, setDrawing] = useState<"starting" | "live" | "flat">("starting");
  const target = isMoved(show) ? 1 : 0;
  const large = size.width >= LARGE.width && size.height >= LARGE.height;
  const room = !wide ? ROOM.phone : large ? ROOM.large : ROOM.wide;

  const motions = useRef<Motion[]>([]);
  motions.current = stars.map(
    (_, i) =>
      motions.current[i] ?? {
        moved: at(target),
        alpha: at(row.includes(i) ? 1 : 0),
        slide: at(1),
        from: 0,
        disk: { x: 0, width: 0 },
      },
  );

  // A star leaving the row keeps the values its label had there as it fades.
  const shows = useRef<Show[]>([]);
  shows.current = stars.map((_, i) => (row.includes(i) ? show : (shows.current[i] ?? show)));

  const layout = useMemo(() => {
    const band = openBand(avoid, size.height);
    const inRow = row.map((i) => stars[i]);
    // The widths its uncertainty allows reach past the star, over and under it.
    const reach = hasErrors(show) ? 1 + Math.max(...inRow.map((s) => s.spread)) : 1;
    const space: RowSpace = {
      width: Math.max(1, size.width - 2 * room.side),
      height: Math.max(24, band.bottom - band.top - room.labels - 2 * room.pad) / reach,
      slot: room.slot,
      gap: room.gap,
    };
    const scale = scaleFor(inRow, same, space, moves);
    // The tallest star there ever is and the labels under it, centered together in the band.
    const block = tallest(inRow, same, scale, moves) * reach + room.labels;
    const under = (band.top + band.bottom + block) / 2 - room.labels;
    const floor = under - (block - room.labels) * (1 - 1 / reach) * 0.5;
    return { space, scale, floor, size };
  }, [stars, row, moves, show, same, room, avoid, size]);

  // Read on every frame, by a drawing started once.
  const latest = useRef({ stars, row, same, layout, wide, room, show, drawing });
  latest.current = { stars, row, same, layout, wide, room, show, drawing };

  /** The scale and the line the stars stand on as drawn, on their way to the layout's. */
  const stand = useRef<{ scale: number; floor: number; size: object; now: number } | null>(null);

  /** Brings the stand nearer the layout's: there at once when the frame has changed size. */
  const settle = (now: number) => {
    const { layout, drawing } = latest.current;
    const was = stand.current;
    const instant = !was || was.size !== layout.size || drawing === "starting";
    const share = instant || prefersReducedMotion() ? 1 : 1 - Math.exp((was.now - now) / SETTLE_MS);
    const near = (from: number, to: number, off: number) =>
      Math.abs(to - from) <= off ? to : from + (to - from) * share;
    stand.current = {
      scale: was ? near(was.scale, layout.scale, layout.scale * 1e-3) : layout.scale,
      floor: was ? near(was.floor, layout.floor, 0.25) : layout.floor,
      size: layout.size,
      now,
    };
    return stand.current;
  };

  /** Puts each star's label and rings where it now is, its numbers as they now are. */
  const place = (disks: Disk[], alphas: number[], moved: number[], floor: number) => {
    const { stars, row, same, wide, room, show, drawing } = latest.current;
    const left = room.side;
    const flat = drawing === "flat";
    disks.forEach((disk, i) => {
      const star = stars[i];
      const x = left + disk.x;
      const errors = hasErrors(shows.current[i]);
      const under = floor + (errors ? (disk.width * star.spread) / 2 : 0);
      const el = labelEls.current[i];
      if (el) {
        el.style.transform = `translate(${x}px, ${under}px) translateX(-50%)`;
        el.style.opacity = String(alphas[i]);
        el.style.visibility = alphas[i] > 0 ? "visible" : "hidden";
      }
      const unit = wide ? "light-years" : "ly";
      setText(
        widthEls.current[i],
        errors ? star.withErrors.width : `${atAGlance(widthAt(star, same, moved[i]), 2)} mas`,
      );
      setText(
        distanceEls.current[i],
        errors
          ? star.withErrors.distance
          : `${atAGlance(distanceAt(star, same, moved[i]), 3)} ${unit}`,
      );
      const ring = ringEls.current[i];
      if (!ring) return;
      circle(ring, x, floor - disk.width / 2, flat ? disk.width : disk.width + 16);
      const small = (RING_GONE - disk.width) / (RING_GONE - RING_FULL);
      ring.style.opacity = String(alphas[i] * (flat ? 1 : Math.min(1, Math.max(0, small))));
    });
    // The widths the uncertainty allows, around the one star of a row that gives them.
    const [i] = row;
    if (!hasErrors(show)) return;
    for (const [k, sign] of [-1, 1].entries()) {
      const el = rangeEls.current[k];
      const { x, width } = disks[i];
      if (el) circle(el, left + x, floor - width / 2, width * (1 + sign * stars[i].spread));
    }
  };

  /** One frame: where every star now is, its label placed, and word of the row's arrival. */
  const frame = () => {
    const { stars, row, same, layout, room } = latest.current;
    const now = performance.now();
    const { scale, floor } = settle(now);
    const moved = motions.current.map((m) => valueOf(m.moved, now));
    const inRow = rowAt(
      row.map((i) => stars[i]),
      same,
      row.map((i) => moved[i]),
      scale,
      layout.space,
    );
    row.forEach((i, k) => {
      const m = motions.current[i];
      const x = m.from + (inRow[k].x - m.from) * valueOf(m.slide, now);
      m.disk = { x, width: inRow[k].width };
    });
    const disks = motions.current.map((m) => m.disk);
    const alphas = motions.current.map((m) => valueOf(m.alpha, now));
    if (layout.size.width > 0) place(disks, alphas, moved, floor);
    const arrived = row.every((i) => progress(motions.current[i].moved, now) === 1);
    if (arrived) onTravel(false);
    const done =
      scale === layout.scale &&
      floor === layout.floor &&
      motions.current.every((m) =>
        [m.moved, m.alpha, m.slide].every((tween) => progress(tween, now) === 1),
      );
    return { disks, alphas, stand: { left: room.side, floor }, done };
  };

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    return () => resize.disconnect();
  }, []);

  const looks = useMemo(() => stars.map((s) => s.look), [stars]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    void import("#/components/apps/portrait/renderer").then(({ startChain }) => {
      if (cancelled) return;
      const view = () => {
        const { disks, alphas, stand } = frame();
        return viewOf(disks, alphas, stand, latest.current.layout.size);
      };
      const started = startChain(canvas, looks, seed, NO_INSETS, view, () => {});
      run.current = started;
      setDrawing(started ? "live" : "flat");
    });
    return () => {
      cancelled = true;
      run.current?.stop();
      run.current = null;
      freeRemoved(canvas);
    };
    // The drawing restarts only for other stars; the rest is read as it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looks, seed]);

  // A new step, or an answer: the row's stars set out from wherever they are. Before paint, so
  // what's said over them never shows the arrival first. Until they've first been drawn (an
  // answer read back from the last visit), they start where they're going.
  useLayoutEffect(() => {
    const now = performance.now();
    const instant = drawing === "starting" || prefersReducedMotion();
    const tween = (from: number, to: number, ms: number, wait = 0): Tween =>
      instant || from === to ? at(to) : { from, to, start: now + wait, ms };
    let travels = false;
    motions.current.forEach((m, i) => {
      const alpha = valueOf(m.alpha, now);
      if (!row.includes(i)) {
        if (m.alpha.to !== 0) m.alpha = tween(alpha, 0, LEAVE_MS);
        return;
      }
      const stays = m.alpha.to === 1 && alpha > 0;
      if (stays) {
        m.from = m.disk.x;
        m.slide = tween(0, 1, SLIDE_MS);
        if (m.moved.to !== target) m.moved = tween(valueOf(m.moved, now), target, MOVE_MS);
      } else {
        m.moved = at(target);
        m.slide = at(1);
        m.alpha = tween(alpha, 1, ENTER_MS, ENTER_AFTER_MS);
      }
      travels ||= progress(m.moved, now) < 1;
    });
    onTravel(travels);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row, target]);

  // The renderer's loop draws the row, but at rest with reduced motion it must be asked, and
  // without a renderer the outlines are moved here.
  useEffect(() => {
    if (drawing === "live") {
      run.current?.redraw();
      return;
    }
    let next = 0;
    const tick = () => {
      if (!frame().done) next = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing, layout, target, row, show]);

  return (
    <div
      ref={boxRef}
      className={cn(
        "absolute inset-0 overflow-hidden transition-opacity duration-700",
        quiet && "opacity-35",
      )}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") onStep(1);
          else if (event.key === "ArrowLeft") onStep(-1);
          else return;
          event.preventDefault();
        }}
        className={cn(
          "absolute inset-0 block size-full outline-none transition-opacity duration-700",
          drawing === "live" ? "opacity-100" : "opacity-0",
        )}
      />
      {stars.map((star, i) => (
        <span
          key={star.name}
          ref={(el) => {
            ringEls.current[i] = el;
          }}
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 rounded-full border border-foreground/50 opacity-0"
        />
      ))}
      {["narrowest", "widest"].map((name, k) => (
        <span
          key={name}
          ref={(el) => {
            rangeEls.current[k] = el;
          }}
          aria-hidden
          className={cn(
            ON_THE_SKY,
            "pointer-events-none absolute top-0 left-0 rounded-full border-2 border-dashed border-white transition-opacity duration-700",
            show === "range" ? "opacity-90" : "opacity-0",
          )}
        />
      ))}
      <ul className="m-0 list-none p-0">
        {stars.map((star, i) => {
          const shown = shows.current[i];
          const here = row.includes(i);
          const sized = shown === "range" || (shown === "sizes" && !traveling);
          return (
            <li
              key={star.name}
              ref={(el) => {
                labelEls.current[i] = el;
              }}
              aria-hidden={!here}
              className={cn(
                ON_THE_SKY,
                room.values,
                "absolute top-0 left-0 flex w-max flex-col items-center pt-2.5 text-center leading-snug whitespace-nowrap text-foreground/85 tabular-nums opacity-0",
                !here && "pointer-events-none",
              )}
            >
              <span className={cn(room.name, "leading-tight font-semibold text-foreground")}>
                {star.name}
              </span>
              <span
                ref={(el) => {
                  widthEls.current[i] = el;
                }}
                hidden={shown === "ecliptic"}
                title={isMoved(shown) ? undefined : star.widthSource}
              />
              <span
                ref={(el) => {
                  distanceEls.current[i] = el;
                }}
                hidden={shown === "widths" || shown === "ecliptic"}
                title={isMoved(shown) ? undefined : star.distanceSource}
              />
              {shown === "ecliptic" && <span title={star.eclipticSource}>{star.ecliptic}</span>}
              {sized && (
                <span
                  title={star.sizeSource}
                  className="animate-in font-semibold text-nebula-soft duration-700 fade-in motion-reduce:animate-none"
                >
                  {hasErrors(shown) ? star.withErrors.size : star.size}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function setText(el: HTMLSpanElement | null, text: string) {
  if (el && el.textContent !== text) el.textContent = text;
}

/** Makes an element a circle around a point, `across` wide, in CSS pixels. */
function circle(el: HTMLElement, x: number, y: number, across: number) {
  el.style.width = el.style.height = `${across}px`;
  el.style.transform = `translate(${x - across / 2}px, ${y - across / 2}px)`;
}
