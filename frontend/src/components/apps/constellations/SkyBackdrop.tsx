import { useEffect, useRef, useState } from "react";
import type { Size } from "./chart";
import {
  SKY_MAP,
  glowOf,
  sampleSky,
  seeded,
  skyGrid,
  tileFile,
  tilesOf,
  type SkyGrid,
  type SkyView,
} from "./sky";

/** A cell of the glow every this many pixels: it is a soft light, and is drawn smoothed. */
const GLOW_STEP = 4;

/** One decorative point of light for about this many square pixels of frame. */
const AREA_PER_POINT = 1500;

/** How long the sky of one constellation takes to give way to the next's. */
const FADE_MS = 1100;

/** Each tile of the map, shrunk to SKY_MAP.tile a side, fetched once per page load. */
const tiles = new Map<number, Promise<Uint8Array>>();

function loadTile(tile: number): Promise<Uint8Array> {
  const kept = tiles.get(tile);
  if (kept) return kept;
  const loading = (async () => {
    const res = await fetch(tileFile(tile));
    if (!res.ok) throw new Error(`The sky map's tile ${tile} answered ${res.status}`);
    const side = SKY_MAP.tile;
    const bitmap = await createImageBitmap(await res.blob(), {
      resizeWidth: side,
      resizeHeight: side,
      resizeQuality: "medium",
    });
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("No 2D canvas");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = ctx.getImageData(0, 0, side, side);
    // The tiles are gray: one channel holds it all.
    const luma = new Uint8Array(side * side);
    for (let i = 0; i < luma.length; i++) luma[i] = data[i * 4];
    return luma;
  })();
  tiles.set(tile, loading);
  loading.catch(() => tiles.delete(tile));
  return loading;
}

/**
 * Paints a constellation's sky: the Milky Way's glow as Gaia's map has it there, then
 * points of light over it, more of them where the glow is brighter.
 *
 * The glow is real. The points are decoration: the map has no single stars in it (they
 * were filtered out, so that none passes for a star on the stellar neighborhood's map),
 * and the API holds no catalog of the sky's faint stars to draw them from. They are kept
 * far fainter and smaller than any star of a figure, and the page says what they are.
 */
function paint(
  canvas: HTMLCanvasElement,
  frame: Size,
  grid: SkyGrid,
  brightness: Float32Array,
  seed: string,
) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(frame.width * ratio);
  canvas.height = Math.round(frame.height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const glow = new ImageData(grid.width, grid.height);
  for (let n = 0; n < brightness.length; n++) {
    const g = glowOf(brightness[n]);
    // Cool and violet where faint, a little warmer toward the bright band.
    glow.data[n * 4] = 150 + 150 * g;
    glow.data[n * 4 + 1] = 160 + 110 * g;
    glow.data[n * 4 + 2] = 255;
    glow.data[n * 4 + 3] = g * 255;
  }
  const small = document.createElement("canvas");
  small.width = grid.width;
  small.height = grid.height;
  small.getContext("2d")?.putImageData(glow, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, grid.width * grid.step * ratio, grid.height * grid.step * ratio);

  const random = seeded(seed);
  const tries = Math.round((frame.width * frame.height) / AREA_PER_POINT) * 3;
  for (let n = 0; n < tries; n++) {
    const x = random() * frame.width;
    const y = random() * frame.height;
    const size = random();
    const light = random();
    const warm = random();
    const cell =
      Math.min(grid.height - 1, Math.floor(y / grid.step)) * grid.width +
      Math.min(grid.width - 1, Math.floor(x / grid.step));
    // Under half of the tries land anywhere; the rest only where the Milky Way glows.
    if (random() > 0.42 + 2.4 * glowOf(brightness[cell])) continue;
    const radius = (0.35 + size ** 4 * 0.75) * ratio;
    ctx.globalAlpha = 0.14 + light ** 3 * 0.4;
    ctx.fillStyle = warm > 0.85 ? "rgb(255, 226, 196)" : "rgb(214, 224, 255)";
    ctx.beginPath();
    ctx.arc(x * ratio, y * ratio, radius, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * The sky behind the carousel, across the whole frame: the Milky Way where it really lies
 * behind the constellation shown, and faint points of light. Each constellation's sky fades
 * in over the last one's. It is dim, and takes no input.
 */
export function SkyBackdrop({
  view,
  frame,
  seed,
}: {
  view: SkyView;
  frame: Size;
  /** What the points of light are scattered by: the constellation, so each has its own. */
  seed: string;
}) {
  const first = useRef<HTMLCanvasElement>(null);
  const second = useRef<HTMLCanvasElement>(null);
  /** Which canvas shows, once one has been painted. */
  const [front, setFront] = useState<0 | 1 | null>(null);
  const frontRef = useRef(front);
  frontRef.current = front;

  useEffect(() => {
    let live = true;
    const grid = skyGrid(view, frame, GLOW_STEP);
    const needed = tilesOf(grid);
    // A tile that fails leaves its part dark: the points of light are still drawn.
    void Promise.all(
      needed.map((tile) =>
        loadTile(tile).then(
          (luma) => [tile, luma] as const,
          () => null,
        ),
      ),
    ).then((loaded) => {
      if (!live) return;
      const back = frontRef.current === 0 ? 1 : 0;
      const canvas = (back === 0 ? first : second).current;
      if (!canvas) return;
      const brightness = sampleSky(grid, new Map(loaded.filter((t) => t !== null)));
      paint(canvas, frame, grid, brightness, seed);
      setFront(back);
    });
    return () => {
      live = false;
    };
  }, [view, frame, seed]);

  const layer =
    "absolute inset-0 size-full transition-opacity ease-out motion-reduce:transition-none";
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-1">
      <canvas
        ref={first}
        className={layer}
        style={{ opacity: front === 0 ? 1 : 0, transitionDuration: `${FADE_MS}ms` }}
      />
      <canvas
        ref={second}
        className={layer}
        style={{ opacity: front === 1 ? 1 : 0, transitionDuration: `${FADE_MS}ms` }}
      />
    </div>
  );
}
