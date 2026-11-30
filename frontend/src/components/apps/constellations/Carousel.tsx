import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { useViewport } from "#/components/apps/viewport/Viewport";
import { carouselLayout, fit, marginsOf, project, skyCenter, type Size } from "./chart";
import { CHART_STYLES, ConstellationChart } from "./ConstellationChart";
import type { ChartStar } from "./data";
import type { Figure } from "./figures";
import type { SkyView } from "./sky";
import { SkyBackdrop } from "./SkyBackdrop";

/** A figure on the carousel, and how many places it is from the one shown. */
export interface CarouselItem {
  figure: Figure;
  stars: (ChartStar | null)[];
  /** 0 is shown, -1 and 1 are its neighbors, -2 and 2 wait out of sight. */
  offset: number;
}

/** How long a figure takes to move from one place to the next. */
const MOVE_MS = 700;

/** The constellation's name under its figure, in pixels: the one shown, and a neighbor. */
const NAME_PX = 28;
const SIDE_NAME_PX = 15;

/** A neighbor's name is left out where its place is narrower than this (a phone). */
const SIDE_NAME_ROOM = 120;

const MOVING =
  "absolute origin-center ease-[cubic-bezier(0.22,0.8,0.24,1)] motion-reduce:transition-none";

type Layout = ReturnType<typeof carouselLayout>;

/** Where a figure's box goes for its place: every figure is laid out in the focus box, then moved. */
function placeTransform(offset: number, { side }: Layout) {
  if (offset === 0) return "translate(0px, 0px) scale(1)";
  const along = offset < 0 ? side.left : side.right;
  if (Math.abs(offset) === 1) return `translate(${along}px, ${side.down}px) scale(${side.scale})`;
  // Beyond the neighbors: farther along and smaller.
  return `translate(${along * 1.75}px, ${side.down * 1.4}px) scale(${side.scale * 0.6})`;
}

/** How a figure looks in its place: the one shown sharp, a neighbor out of focus, the rest gone. */
function placeLook(offset: number): React.CSSProperties {
  if (offset === 0) return { opacity: 1, zIndex: 2 };
  if (Math.abs(offset) === 1) return { filter: "blur(1.5px)", opacity: 0.72, zIndex: 1 };
  return { filter: "blur(5px)", opacity: 0, zIndex: 0 };
}

/**
 * The carousel, across the whole frame: the constellation shown in the middle, in focus,
 * and its two neighbors at the sides, smaller and out of focus, each with its name under
 * it. Paging moves each figure along to its next place, the old one shrinking away as the
 * new one comes into focus. A neighbor is a link to itself, as are the arrows at the
 * frame's edges. Behind them all is the sky of the constellation shown.
 */
export function Carousel({
  items,
  route,
  picked,
  onPick,
  onStep,
}: {
  /** The figures to draw, in a steady order, so each keeps its element as it moves. */
  items: CarouselItem[];
  route: "/apps/constellations";
  picked: number | null;
  onPick: (index: number | null) => void;
  /** A swipe across the frame: to the next (1) or the previous (-1). */
  onStep: (by: -1 | 1) => void;
}) {
  const { insets } = useViewport();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      setSize((prev) =>
        prev && prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  const layout = size && carouselLayout(size, insets);
  const { focus } = layout ?? {};
  const focusSize = focus && { width: focus.width, height: focus.height };
  // The chart lays itself out again only when the box changes, not on every render.
  const chartSize = useStable(focusSize ?? null);

  // How the chart of the one shown lies in the frame, for the sky behind it: the same
  // center and fit as ConstellationChart's, so the Milky Way sits where the stars are.
  const shown = items.find((item) => item.offset === 0);
  const shownStars = shown?.stars;
  const focusX = focus?.x;
  const focusY = focus?.y;
  const sky = useMemo<SkyView | null>(() => {
    if (!chartSize || !shownStars || focusX === undefined || focusY === undefined) return null;
    const positions = shownStars.flatMap((s) => (s ? [s.position] : []));
    if (positions.length === 0) return null;
    const center = skyCenter(positions);
    const { scale, origin, middle } = fit(project(positions, center), chartSize);
    return { center, scale, origin, at: { x: focusX + middle.x, y: focusY + middle.y } };
  }, [chartSize, shownStars, focusX, focusY]);

  const nameTop = chartSize && chartSize.height - marginsOf(chartSize).bottom * 0.7;

  return (
    <div
      ref={box}
      // Its own stacking context, so nothing in it rises over the frame's panels.
      className="absolute inset-0 isolate touch-pan-y overflow-hidden"
      onPointerDown={(event) => {
        swipe.current =
          event.pointerType === "mouse" ? null : { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const from = swipe.current;
        swipe.current = null;
        if (!from) return;
        const dx = event.clientX - from.x;
        const dy = event.clientY - from.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) onStep(dx < 0 ? 1 : -1);
      }}
      onPointerCancel={() => {
        swipe.current = null;
      }}
    >
      <style>{CHART_STYLES}</style>
      {sky && size && shown && <SkyBackdrop view={sky} frame={size} seed={shown.figure.key} />}

      {layout &&
        focus &&
        chartSize &&
        items.map(({ figure, stars, offset }) => (
          <div
            key={figure.key}
            inert={offset !== 0}
            aria-hidden={offset !== 0}
            className={cn(MOVING, "transition-[transform,filter,opacity] will-change-transform")}
            style={{
              left: focus.x,
              top: focus.y,
              width: focus.width,
              height: focus.height,
              transitionDuration: `${MOVE_MS}ms`,
              transform: placeTransform(offset, layout),
              ...placeLook(offset),
            }}
          >
            <ConstellationChart
              figure={figure}
              stars={stars}
              size={chartSize}
              focused={offset === 0}
              picked={offset === 0 ? picked : null}
              onPick={onPick}
            />
          </div>
        ))}

      {/*
        Each figure's name, under it. It moves as its figure does, in a box of its own that
        isn't blurred, and is scaled back up at the side so it stays readable there.
      */}
      {layout &&
        focus &&
        nameTop !== null &&
        items.map(({ figure, offset }) => {
          const here = offset === 0;
          const beside = Math.abs(offset) === 1;
          const room = Math.min(focus.x, (size?.width ?? 0) - focus.x - focus.width);
          return (
            <div
              key={figure.key}
              aria-hidden
              className={cn(MOVING, "pointer-events-none z-4 transition-[transform,opacity]")}
              style={{
                left: focus.x,
                top: focus.y,
                width: focus.width,
                height: focus.height,
                transitionDuration: `${MOVE_MS}ms`,
                transform: placeTransform(offset, layout),
                opacity: here || (beside && room >= SIDE_NAME_ROOM) ? 1 : 0,
              }}
            >
              <div
                className="absolute inset-x-0 flex origin-top flex-col items-center gap-1.5 transition-transform ease-[cubic-bezier(0.22,0.8,0.24,1)] motion-reduce:transition-none"
                style={{
                  top: nameTop,
                  transitionDuration: `${MOVE_MS}ms`,
                  transform: `scale(${here ? 1 : SIDE_NAME_PX / NAME_PX / layout.side.scale})`,
                }}
              >
                <span
                  className={cn(
                    "font-display leading-none font-black whitespace-nowrap transition-colors duration-500 font-stretch-125%",
                    here ? "text-foreground" : "text-muted-foreground",
                  )}
                  style={{ fontSize: NAME_PX }}
                >
                  {figure.name}
                </span>
                <span
                  className={cn(
                    "text-[10px] font-medium tracking-[0.22em] whitespace-nowrap text-muted-foreground uppercase transition-opacity duration-500",
                    here ? "opacity-100" : "opacity-0",
                  )}
                >
                  {figure.meaning}
                </span>
              </div>
            </div>
          );
        })}

      {layout &&
        focus &&
        items.map(({ figure, offset }) =>
          Math.abs(offset) === 1 ? (
            <SideLink
              key={figure.key}
              figure={figure}
              route={route}
              side={offset < 0 ? "left" : "right"}
              layout={layout}
              frameWidth={size.width}
            />
          ) : null,
        )}

      <p className="pointer-events-none absolute bottom-1 left-2 text-[9px] text-muted-foreground/50 sm:right-3 sm:left-auto">
        Milky Way: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO
      </p>
    </div>
  );
}

/**
 * A neighbor's place at the side of the frame, as a link to it: the whole of it can be
 * clicked, with an arrow at the frame's edge.
 */
function SideLink({
  figure,
  route,
  side,
  layout,
  frameWidth,
}: {
  figure: Figure;
  route: "/apps/constellations";
  side: "left" | "right";
  layout: Layout;
  frameWidth: number;
}) {
  const { focus, side: at } = layout;
  const width = Math.max(44, side === "left" ? focus.x : frameWidth - focus.x - focus.width);
  const height = Math.max(96, focus.height * at.scale);
  const middle = focus.y + focus.height / 2 + at.down;
  return (
    <Link
      to={route}
      search={{ c: figure.key }}
      aria-label={`${side === "left" ? "Previous" : "Next"}: ${figure.name}`}
      title={`${figure.name} (${side === "left" ? "←" : "→"})`}
      className="group absolute z-3 text-muted-foreground transition-colors hover:text-foreground"
      style={{ [side]: 0, width, top: middle - height / 2, height }}
    >
      <span
        className={cn(
          "absolute top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-border/70 bg-background/50 backdrop-blur transition-colors group-hover:border-nebula/60 [&_svg]:size-4",
          side === "left" ? "left-1 sm:left-3" : "right-1 sm:right-3",
        )}
      >
        {side === "left" ? <ChevronLeftIcon /> : <ChevronRightIcon />}
      </span>
    </Link>
  );
}

/** The same object for as long as a size stays the same, so memos keyed on it hold. */
function useStable(size: Size | null) {
  const kept = useRef(size);
  if (
    kept.current?.width !== size?.width ||
    kept.current?.height !== size?.height ||
    (kept.current === null) !== (size === null)
  ) {
    kept.current = size;
  }
  return kept.current;
}
