// The sky behind the carousel: where each point of the frame looks on Gaia's all-sky map,
// so the Milky Way's glow is drawn where it really is behind the constellation shown. The
// map is the stellar neighborhood's (public/sky/gaia-edr3, built by
// frontend/scripts/build-sky-map.py; ESA/Gaia/DPAC, CC BY-SA 3.0 IGO). Nothing here draws;
// SkyBackdrop does.
import { basisOf, unproject, type Size, type SkyPoint, type Vec } from "./chart";

const RAD = Math.PI / 180;

/**
 * The map's luma tiles as published, and the size each is kept at here. The backdrop is a
 * soft glow, so a quarter of the resolution each way is plenty, and the whole sky then
 * costs 2 MB of memory in place of 32.
 */
export const SKY_MAP = {
  base: "/sky/gaia-edr3/",
  rows: 2,
  columns: 4,
  /** A tile's side as kept, in pixels. */
  tile: 512,
};

const MAP_WIDTH = SKY_MAP.columns * SKY_MAP.tile;
const MAP_HEIGHT = SKY_MAP.rows * SKY_MAP.tile;

/** ICRS to galactic coordinates (the IAU's 1958 system, as rotated to J2000). */
const TO_GALACTIC = [
  [-0.0548755604162154, -0.873437090234885, -0.4838350155487132],
  [0.4941094278755837, -0.4448296299600112, 0.746982244497219],
  [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
] as const;

/** A direction in ICRS as galactic longitude (−180° to 180°) and latitude, in degrees. */
export function galactic(v: Vec) {
  const [a, b, c] = TO_GALACTIC;
  const x = a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
  const y = b[0] * v[0] + b[1] * v[1] + b[2] * v[2];
  const z = c[0] * v[0] + c[1] * v[1] + c[2] * v[2];
  return { l: Math.atan2(y, x) / RAD, b: Math.asin(Math.max(-1, Math.min(1, z))) / RAD };
}

/**
 * Where galactic coordinates fall on the map as kept: an equirectangular projection with
 * l = 0 in the middle, l growing to the left, and b = +90° at the top.
 */
export function mapPixel(l: number, b: number) {
  return { x: (0.5 - l / 360) * MAP_WIDTH, y: ((90 - b) / 180) * MAP_HEIGHT };
}

/** How the chart of the constellation shown lies in the frame. */
export interface SkyView {
  /** The chart's center on the sky, and its scale there in pixels per degree. */
  center: SkyPoint;
  scale: number;
  /** A point of the chart, in its projected degrees, and the frame pixel it's drawn at. */
  origin: { x: number; y: number };
  at: { x: number; y: number };
}

/** A grid over the frame, one cell every `step` pixels, and where each looks on the map. */
export interface SkyGrid {
  width: number;
  height: number;
  step: number;
  /** Map pixels, row by row. */
  xs: Float32Array;
  ys: Float32Array;
}

export function skyGrid(view: SkyView, frame: Size, step: number): SkyGrid {
  const width = Math.max(1, Math.ceil(frame.width / step));
  const height = Math.max(1, Math.ceil(frame.height / step));
  const xs = new Float32Array(width * height);
  const ys = new Float32Array(width * height);
  const basis = basisOf(view.center);
  for (let j = 0; j < height; j++) {
    const y = ((j + 0.5) * step - view.at.y) / view.scale + view.origin.y;
    for (let i = 0; i < width; i++) {
      const x = ((i + 0.5) * step - view.at.x) / view.scale + view.origin.x;
      const { l, b } = galactic(unproject(x, y, basis));
      const pixel = mapPixel(l, b);
      xs[j * width + i] = pixel.x;
      ys[j * width + i] = pixel.y;
    }
  }
  return { width, height, step, xs, ys };
}

/** A map pixel's tile, as `row * columns + column`. Longitude wraps; latitude doesn't. */
function tileOf(x: number, y: number) {
  const column = (((Math.floor(x) % MAP_WIDTH) + MAP_WIDTH) % MAP_WIDTH) >> 9;
  const row = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.floor(y))) >> 9;
  return row * SKY_MAP.columns + column;
}

/** The tiles a grid reads, with the neighbors its interpolation reaches into. */
export function tilesOf(grid: SkyGrid) {
  const tiles = new Set<number>();
  for (let n = 0; n < grid.xs.length; n++) {
    tiles.add(tileOf(grid.xs[n], grid.ys[n]));
    tiles.add(tileOf(grid.xs[n] + 1, grid.ys[n] + 1));
  }
  return [...tiles].sort((a, b) => a - b);
}

/** A tile's file: `y-<row>-<column>.jpg`. */
export function tileFile(tile: number) {
  return `${SKY_MAP.base}y-${Math.floor(tile / SKY_MAP.columns)}-${tile % SKY_MAP.columns}.jpg`;
}

/**
 * The map's brightness at each cell of a grid, 0 to 1, interpolated between its pixels. A
 * tile that isn't loaded reads as dark.
 */
export function sampleSky(grid: SkyGrid, tiles: Map<number, Uint8Array>) {
  const side = SKY_MAP.tile;
  const read = (x: number, y: number) => {
    const data = tiles.get(tileOf(x, y));
    if (!data) return 0;
    const px = (((x % MAP_WIDTH) + MAP_WIDTH) % MAP_WIDTH) & (side - 1);
    const py = Math.max(0, Math.min(MAP_HEIGHT - 1, y)) & (side - 1);
    return data[py * side + px];
  };
  const out = new Float32Array(grid.xs.length);
  for (let n = 0; n < out.length; n++) {
    // Pixel centers are at half-integers.
    const x = grid.xs[n] - 0.5;
    const y = grid.ys[n] - 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const top = read(x0, y0) * (1 - fx) + read(x0 + 1, y0) * fx;
    const bottom = read(x0, y0 + 1) * (1 - fx) + read(x0 + 1, y0 + 1) * fx;
    out[n] = (top * (1 - fy) + bottom * fy) / 255;
  }
  return out;
}

/**
 * How brightly the backdrop glows for a map brightness: nothing for the dark sky away from
 * the Milky Way, and never enough to compete with the constellation drawn over it.
 */
export function glowOf(brightness: number) {
  const lifted = Math.max(0, brightness - GLOW_FLOOR) / (1 - GLOW_FLOOR);
  return Math.min(GLOW_MOST, lifted ** 1.15 * 0.5);
}

const GLOW_FLOOR = 0.085;
export const GLOW_MOST = 0.26;

/** A repeatable random number generator (mulberry32), seeded by a string. */
export function seeded(seed: string) {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
