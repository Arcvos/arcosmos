import {
  Dictionary,
  Float32,
  Int32,
  Int64,
  Int8,
  Table,
  tableToIPC,
  Uint8,
  Utf8,
  vectorFromArray,
} from "apache-arrow";
import { describe, expect, it } from "vite-plus/test";
import { readAllStars } from "#/components/apps/neighborhood/allStars";
import { colorTemperature } from "#/components/apps/neighborhood/stars";
import { powerOfTen } from "./draw";
import {
  census,
  clampView,
  HOME,
  indexOfRow,
  nearestStar,
  panBy,
  placeStars,
  rowOfKey,
  ticks,
  toData,
  toScreen,
  visibility,
  zoomAbout,
  zoomOf,
  type Rect,
} from "./plot";
import {
  absoluteGOfLuminosity,
  absoluteGOfRadius,
  bpRpForTemperature,
  isGiant,
  isWhiteDwarf,
  SPECTRAL_BANDS,
  SUN,
} from "./scales";
import { gaiaIdOf, filtersOf, parseSearch, selectionOf, selectionParam } from "./search";
import { packStars, STAR_BYTES } from "./gpuStars";
import { accumulate, kernelOf, LEAST_WEIGHT, pointOf, toneMap } from "./splat";
import { identifierOf } from "#/lib/identifiers";
import {
  brightOfObject,
  placeBrightest,
  shownBrightest,
  type BrightBody,
  type BrightStar,
} from "./bright";
import { placeName } from "./draw";

/**
 * A small GET /stars/all stream: the Sun's row, Sirius (no Gaia G, Hipparcos values), a red
 * dwarf, a white dwarf, a giant, a star with a G but no color, and a brown dwarf with nothing.
 */
async function sample() {
  const table = new Table({
    catalog: vectorFromArray(
      ["cns5", "cns5", "gcns", "gcns", "gcns", "gcns", "cns5"],
      new Dictionary(new Utf8(), new Int8()),
    ),
    record: vectorFromArray([1n, 245n, 11n, 12n, 13n, 14n, 2194n], new Int64()),
    x: vectorFromArray([0, 2.64, 10, 0, 0, 30, 2], new Float32()),
    y: vectorFromArray([0, 0, 0, 20, 0, 0, 0], new Float32()),
    z: vectorFromArray([0, 0, 0, 0, 80, 0, 0], new Float32()),
    bp_rp: vectorFromArray([null, null, 2.8, 0.2, 1.2, null, null], new Float32()),
    absolute_g_mag: vectorFromArray([null, null, 11.5, 12.5, 0.5, 6, null], new Float32()),
    parallax_over_error: vectorFromArray([null, 240, 400, 80, 3, 50, 30], new Float32()),
    planet_count: vectorFromArray([8, 0, 1, 0, 0, 0, 0], new Uint8()),
    gj: vectorFromArray([null, "244", null, null, null, null, null], new Utf8()),
    component: vectorFromArray([null, "A", null, null, null, null, null], new Utf8()),
    hip: vectorFromArray([null, 32349, null, null, null, null, null], new Int32()),
    name: vectorFromArray(["Sun", "Sirius", "Red", "White", "Giant", null, null], new Utf8()),
    g_rp_from_hip: vectorFromArray([null, 0.0066, null, null, null, null, null], new Float32()),
    absolute_g_mag_from_hip: vectorFromArray(
      [null, 1.83, null, null, null, null, null],
      new Float32(),
    ),
  });
  return placeStars(await readAllStars(tableToIPC(table, "stream")));
}

const RECT: Rect = { left: 100, top: 50, width: 640, height: 500 };

describe("placing the stars", () => {
  it("plots the rows with an absolute G and a color, and counts the rest", async () => {
    const p = await sample();
    expect(p.count).toBe(4);
    expect([...p.rows]).toEqual([1, 2, 3, 4]);
    expect(p.unplotted).toBe(3);
    expect(p.reach).toBeCloseTo(80);
    expect(p.distance[1]).toBeCloseTo(10);
    // At 10 pc a star's apparent magnitude is its absolute one.
    expect(p.apparentG[1]).toBeCloseTo(11.5);
    expect(p.apparentG[3]).toBeCloseTo(0.5 + 5 * Math.log10(80) - 5);
  });

  it("places a star Gaia has no G for by CNS5's values from Hipparcos", async () => {
    const p = await sample();
    expect(p.convertedCount).toBe(1);
    expect([...p.converted]).toEqual([1, 0, 0, 0]);
    expect(p.absoluteG[0]).toBeCloseTo(1.83);
    // Sirius, an A star: its G - RP stands for a BP - RP near zero.
    expect(p.bpRp[0]).toBeGreaterThan(-0.15);
    expect(p.bpRp[0]).toBeLessThan(0.15);
  });

  it("finds a row by its key, and a plotted star by its row", async () => {
    const p = await sample();
    expect(rowOfKey(p.all, "gcns:12")).toBe(3);
    expect(rowOfKey(p.all, "gcns:999")).toBe(-1);
    expect(rowOfKey(p.all, "tycho:12")).toBe(-1);
    expect(rowOfKey(p.all, "gcns:x")).toBe(-1);
    expect(indexOfRow(p, 3)).toBe(2);
    expect(indexOfRow(p, 0)).toBe(-1);
    expect(indexOfRow(p, 5)).toBe(-1);
  });
});

describe("filters and the census", () => {
  it("shows stars by distance, parallax quality and brightness in our sky", async () => {
    const p = await sample();
    const shown = (search: Parameters<typeof filtersOf>[0]) => [
      ...visibility(p, filtersOf(search)),
    ];
    expect(shown({})).toEqual([1, 1, 1, 1]);
    expect(shown({ d: 15 })).toEqual([1, 1, 0, 0]);
    expect(shown({ poe: 100 })).toEqual([1, 1, 0, 0]);
    // Sirius, and the giant at 80 pc (apparent G 5.0): the white dwarf and red dwarf are faint.
    expect(shown({ eye: true })).toEqual([1, 0, 0, 1]);
  });

  it("counts the shown stars, the regions and the selection", async () => {
    const p = await sample();
    const all = visibility(p, filtersOf({}));
    expect(census(p, all, null)).toEqual({
      shown: 4,
      fainterThanSun: 2,
      whiteDwarfs: 1,
      giants: 1,
      selected: 0,
    });
    expect(census(p, all, { x0: 0.1, x1: 1.5, y0: 0, y1: 13 }).selected).toBe(2);
    expect(census(p, visibility(p, filtersOf({ d: 15 })), null).shown).toBe(2);
  });
});

describe("the view", () => {
  it("maps the diagram to the screen and back", () => {
    const [x, y] = toScreen(HOME, RECT, HOME.x0, HOME.y1);
    expect([x, y]).toEqual([100, 550]);
    const [bpRp, g] = toData(HOME, RECT, ...toScreen(HOME, RECT, 0.82, 4.67));
    expect(bpRp).toBeCloseTo(0.82);
    expect(g).toBeCloseTo(4.67);
  });

  it("zooms about a point, which stays where it is", () => {
    const zoomed = zoomAbout(HOME, 0.25, 0.75, 4);
    expect(zoomOf(zoomed)).toBeCloseTo(4);
    const before = toData(HOME, RECT, 100 + 160, 50 + 375);
    const after = toData(zoomed, RECT, 100 + 160, 50 + 375);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it("keeps its proportions at the limits, and stays inside them", () => {
    const close = zoomAbout(HOME, 0.5, 0.5, 1e6);
    const far = zoomAbout(HOME, 0.5, 0.5, 1e-6);
    const shape = (v: typeof HOME) => (v.x1 - v.x0) / (v.y1 - v.y0);
    expect(shape(close)).toBeCloseTo(shape(HOME));
    expect(shape(far)).toBeCloseTo(shape(HOME));
    expect(zoomOf(close)).toBeGreaterThan(50);
    expect(zoomOf(far)).toBeLessThan(1);
    const dragged = panBy(far, 100, 100);
    expect(dragged).toEqual(clampView(dragged));
    expect(dragged.x1 - dragged.x0).toBeCloseTo(far.x1 - far.x0);
  });

  it("pans with a drag: the stars follow the pointer", () => {
    const moved = panBy(HOME, 0.1, 0);
    expect(moved.x0).toBeCloseTo(HOME.x0 - 0.1 * (HOME.x1 - HOME.x0));
  });

  it("finds the shown star nearest the pointer, within reach", async () => {
    const p = await sample();
    const all = visibility(p, filtersOf({}));
    const [x, y] = toScreen(HOME, RECT, 2.8, 11.5);
    expect(nearestStar(p, all, HOME, RECT, x + 4, y - 3, 12)).toBe(1);
    expect(nearestStar(p, all, HOME, RECT, x + 40, y, 12)).toBe(-1);
    expect(nearestStar(p, visibility(p, filtersOf({ d: 5 })), HOME, RECT, x, y, 12)).toBe(-1);
  });

  it("marks axes at round values", () => {
    expect(ticks(-0.9, 5.5, 7)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ticks(-4.5, 20.5, 6)).toEqual([0, 5, 10, 15, 20]);
    expect(ticks(0.11, 0.39, 3)).toEqual([0.2, 0.3]);
    expect(ticks(1, 1, 5)).toEqual([]);
  });
});

describe("the scales", () => {
  it("inverts the main-sequence color and temperature table", () => {
    for (const kelvin of [9000, 5770, 4000, 3000]) {
      expect(colorTemperature(bpRpForTemperature(kelvin))).toBeCloseTo(kelvin, 0);
    }
    expect(bpRpForTemperature(5770)).toBeCloseTo(SUN.bpRp, 2);
    expect(bpRpForTemperature(1e6)).toBe(-0.35);
    expect(bpRpForTemperature(100)).toBe(5.8);
  });

  it("orders the spectral classes from blue to red, the Sun in G", () => {
    expect(SPECTRAL_BANDS.map((b) => b.letter).join("")).toBe("BAFGKML");
    for (let i = 1; i < SPECTRAL_BANDS.length; i++) {
      expect(SPECTRAL_BANDS[i].from).toBe(SPECTRAL_BANDS[i - 1].to);
      expect(SPECTRAL_BANDS[i].to).toBeGreaterThan(SPECTRAL_BANDS[i].from);
    }
    const g = SPECTRAL_BANDS.find((b) => b.letter === "G")!;
    expect(SUN.bpRp).toBeGreaterThan(g.from);
    expect(SUN.bpRp).toBeLessThan(g.to);
  });

  it("puts 2.5 magnitudes to a factor of ten in luminosity", () => {
    expect(absoluteGOfLuminosity(1)).toBe(SUN.absoluteG);
    expect(absoluteGOfLuminosity(100)).toBeCloseTo(SUN.absoluteG - 5);
    expect(absoluteGOfLuminosity(0.0001)).toBeCloseTo(SUN.absoluteG + 10);
  });

  it("draws the radius lines through the Sun, five magnitudes per factor of ten", () => {
    expect(absoluteGOfRadius(SUN.bpRp, 1)).toBeCloseTo(SUN.absoluteG, 1);
    expect(absoluteGOfRadius(1.5, 0.1) - absoluteGOfRadius(1.5, 1)).toBeCloseTo(5);
    // At one radius a cooler star is fainter.
    expect(absoluteGOfRadius(2.5, 1)).toBeGreaterThan(absoluteGOfRadius(0.5, 1));
    // Known stars land near their lines: an M0 dwarf (0.59 R☉, M_G about 8.2), an A0 dwarf
    // (2.2 R☉, about 1.1), a white dwarf (0.0125 R☉ at BP - RP 0, about 12).
    expect(absoluteGOfRadius(1.84, 0.59)).toBeGreaterThan(7.6);
    expect(absoluteGOfRadius(1.84, 0.59)).toBeLessThan(8.6);
    expect(absoluteGOfRadius(0, 2.2)).toBeGreaterThan(0.7);
    expect(absoluteGOfRadius(0, 2.2)).toBeLessThan(1.6);
    expect(absoluteGOfRadius(0, 0.0125)).toBeGreaterThan(11.5);
    expect(absoluteGOfRadius(0, 0.0125)).toBeLessThan(13);
  });

  it("tells the regions apart, and leaves the main sequence in neither", () => {
    expect(isWhiteDwarf(0.2, 12.5)).toBe(true);
    expect(isGiant(1.2, 0.5)).toBe(true);
    for (const [bpRp, g] of [
      [SUN.bpRp, SUN.absoluteG],
      [0, 1.2],
      [1.84, 8.2],
      [2.8, 11.5],
      [4.5, 16],
    ]) {
      expect(isWhiteDwarf(bpRp, g)).toBe(false);
      expect(isGiant(bpRp, g)).toBe(false);
    }
  });

  it("prints powers of ten", () => {
    expect([2, 0, -2, 4, -4, 10].map(powerOfTen)).toEqual([
      "100",
      "1",
      "0.01",
      "10⁴",
      "10⁻⁴",
      "10¹⁰",
    ]);
  });
});

describe("the URL", () => {
  it("keeps only what differs from the opening diagram", () => {
    expect(parseSearch({})).toEqual({});
    expect(
      parseSearch({ q: 31, d: "10", poe: 20, eye: "true", regions: false, radii: true }),
    ).toEqual({ q: "31", d: 10, poe: 20, eye: true, regions: false, radii: true });
    expect(parseSearch({ d: -5, poe: "x", eye: false, regions: true, sel: "1,2,3" })).toEqual({});
  });

  it("reads and writes a selection, its corners in order", () => {
    const box = selectionOf("1.9,-0.6,17.5,9.5");
    expect(box).toEqual({ x0: -0.6, x1: 1.9, y0: 9.5, y1: 17.5 });
    expect(selectionParam(box!)).toBe("-0.6,1.9,9.5,17.5");
    expect(parseSearch({ sel: "1.9,-0.6,17.5,9.5" }).sel).toBe("-0.6,1.9,9.5,17.5");
    expect(selectionOf("0,0,1,2")).toBeNull();
    expect(selectionOf("a,b,c,d")).toBeNull();
  });
});

describe("drawing the stars", () => {
  it("draws a star as a sharp disc once the view has closed in", async () => {
    const p = await sample();
    const mask = visibility(p, filtersOf({}));
    // A view 0.02 mag of color wide around the Sun-like star's place, 100 pixels across.
    const index = [...mask.keys()].find((i) => mask[i])!;
    const [x, y] = [p.bpRp[index], p.absoluteG[index]];
    const view = { x0: x - 0.01, x1: x + 0.01, y0: y - 0.01, y1: y + 0.01 };
    const size = 100;
    const sums = new Float32Array(size * size * 3);
    const point = pointOf(8);
    expect("radius" in point && point.edge).toBe(1);
    expect("radius" in pointOf(0.8)).toBe(false);
    accumulate(sums, size, size, p, mask, view, point, null);
    const light = (px: number) => {
      const at = (50 * size + px) * 3;
      return Math.max(sums[at], sums[at + 1], sums[at + 2]);
    };
    // Flat across the disc, and gone within two pixels of its edge.
    expect(light(50)).toBeGreaterThan(0);
    expect(light(56)).toBeCloseTo(light(50), 6);
    expect(light(60)).toBe(0);
  });

  it("lights the pixels at each shown star's place, in its color", async () => {
    const p = await sample();
    const [width, height] = [64, 50];
    const sums = new Float32Array(width * height * 3);
    const mask = visibility(p, filtersOf({}));
    accumulate(sums, width, height, p, mask, HOME, kernelOf(0.5), null);
    const pixels = new Uint8ClampedArray(width * height * 4);
    toneMap(sums, pixels);
    const at = (bpRp: number, g: number) => {
      const [x, y] = toData(HOME, { left: 0, top: 0, width: 1, height: 1 }, 0, 0);
      const px = Math.floor(((bpRp - x) / (HOME.x1 - HOME.x0)) * width);
      const py = Math.floor(((g - y) / (HOME.y1 - HOME.y0)) * height);
      return (py * width + px) * 4;
    };
    const red = at(2.8, 11.5);
    expect(pixels[red + 3]).toBeGreaterThan(120);
    // A red dwarf's pixel is redder than it is blue; a white dwarf's isn't.
    expect(pixels[red]).toBeGreaterThan(pixels[red + 2]);
    const white = at(0.2, 12.5);
    expect(pixels[white + 2]).toBeGreaterThanOrEqual(pixels[white]);
    // Nothing is drawn where there is no star.
    expect(pixels[at(4.5, 2) + 3]).toBe(0);
    const lit = pixels.filter((_, i) => i % 4 === 3 && pixels[i] > 0).length;
    expect(lit).toBeGreaterThanOrEqual(4);
  });

  it("dims the stars outside a selection, and hides those the filters do", async () => {
    const p = await sample();
    const [width, height] = [64, 50];
    const total = (mask: Uint8Array, selection: Parameters<typeof accumulate>[7]) => {
      const sums = new Float32Array(width * height * 3);
      accumulate(sums, width, height, p, mask, HOME, kernelOf(0.5), selection);
      return sums.reduce((a, b) => a + b, 0);
    };
    const all = visibility(p, filtersOf({}));
    const full = total(all, null);
    expect(total(all, { x0: 2, x1: 3, y0: 11, y1: 12 })).toBeLessThan(full * 0.6);
    expect(total(visibility(p, filtersOf({ d: 5 })), null)).toBeLessThan(full * 0.5);
    expect(total(new Uint8Array(p.count), null)).toBe(0);
  });

  it("packs the shown stars for the GPU, each with its own place and color", async () => {
    const p = await sample();
    const mask = visibility(p, filtersOf({ d: 5 }));
    const shown = [...mask.keys()].filter((i) => mask[i]);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(p.count);
    const { count, bytes } = packStars(p, mask);
    expect(count).toBe(shown.length);
    expect(bytes.byteLength).toBe(count * STAR_BYTES);
    const view = new DataView(bytes);
    shown.forEach((i, n) => {
      const at = n * STAR_BYTES;
      expect(view.getFloat32(at, true)).toBe(p.bpRp[i]);
      expect(view.getFloat32(at + 4, true)).toBe(p.absoluteG[i]);
      expect([0, 1, 2].map((c) => view.getUint8(at + 8 + c))).toEqual([
        ...p.rgb.subarray(i * 3, i * 3 + 3),
      ]);
    });
    expect(packStars(p, new Uint8Array(p.count)).count).toBe(0);
  });

  it("gives the GPU the same soft point, as its width and reach", () => {
    // gpuStars.ts draws a soft point from sigma, reach and LEAST_WEIGHT alone.
    for (const radius of [0.2, 0.5, 0.62, 0.9, 1.29]) {
      const k = kernelOf(radius);
      const weights = new Map(Array.from(k.weight, (w, i) => [`${k.dx[i]},${k.dy[i]}`, w]));
      for (let y = -k.reach - 1; y <= k.reach + 1; y++) {
        for (let x = -k.reach - 1; x <= k.reach + 1; x++) {
          const inside = Math.max(Math.abs(x), Math.abs(y)) <= k.reach;
          const w = Math.exp(-(x * x + y * y) / (2 * k.sigma ** 2));
          expect(weights.get(`${x},${y}`) ?? 0).toBeCloseTo(inside && w >= LEAST_WEIGHT ? w : 0, 6);
        }
      }
    }
  });

  it("never clips: a thousand stars in one pixel are bright, not overflowed", () => {
    const sums = Float32Array.from([900, 400, 300]);
    const pixels = new Uint8ClampedArray(4);
    toneMap(sums, pixels);
    expect(pixels[3]).toBe(255);
    expect(pixels[0]).toBe(255);
    expect(pixels[1]).toBeLessThan(255);
  });
});

/**
 * A star as GET /stars/bright lists one, with the estimate that places it. Its distance is the
 * API's from its Hipparcos parallax, at 5 sigma or better, unless `more` gives one.
 */
function bright(
  hip: number,
  name: string | null,
  more: Partial<BrightStar> & { color?: number | null; magnitude?: number; plx?: [number, number] },
): BrightStar {
  const [plx, error] = more.plx ?? [6.55, 0.83];
  const mag = (value: number, sigma: number | null = null) => ({
    value,
    unit: "mag" as const,
    uncertainty: sigma === null ? null : { kind: "symmetric" as const, value: sigma },
  });
  return {
    object: name
      ? {
          id: `00000000-0000-4000-8000-${String(hip).padStart(12, "0")}`,
          canonical_name: name,
          object_type: "star",
        }
      : null,
    hip,
    nearby_star: more.nearby_star ?? null,
    position: { ra: 88.79, dec: 7.4, unit: "deg", frame: "ICRS", epoch: 1991.25 },
    parallax: { value: plx, unit: "mas", uncertainty: { kind: "symmetric", value: error } },
    distance_from_sun:
      more.distance_from_sun !== undefined
        ? more.distance_from_sun
        : plx > 0 && plx / error >= 5
          ? fromParallax(plx, error)
          : null,
    photometry: {
      hp_mag: mag(0.5, 0.02),
      b_v: mag(1.5, 0.5),
      v_i: mag(2.32),
      gaia_estimate: {
        g_mag: { ...mag(-0.58, 0.085), from: "v_i" },
        bp_rp: more.color === null ? null : mag(more.color ?? 2.5, 0.082),
        absolute_g_mag: {
          ...mag(more.magnitude ?? -6.5, 0.29),
          parallax_uncertainty: { kind: "symmetric", value: 0.28 },
        },
      },
    },
    source: { catalog: "hipparcos", release: "2026-11-30", record: String(hip) },
  };
}

/** The distance the API derives from a Hipparcos parallax. */
function fromParallax(plx: number, error: number): BrightStar["distance_from_sun"] {
  const symmetric = (value: number) => ({ kind: "symmetric" as const, value });
  return {
    quantity: "distance",
    value: 1000 / plx,
    unit: "pc",
    uncertainty: symmetric(((1000 / plx) * error) / plx),
    method: "parallax",
    inputs: [
      {
        quantity: "parallax",
        value: plx,
        unit: "mas",
        uncertainty: symmetric(error),
        source: { catalog: "hipparcos", release: "2026-11-30" },
      },
    ],
  } as BrightStar["distance_from_sun"];
}

const listed = (data: BrightStar[]) => ({ data, metadata: {} }) as unknown as BrightBody;

describe("the brightest stars", () => {
  it("marks a star beyond the table from its estimate", async () => {
    const p = await sample();
    const { stars, marked, unplaced } = placeBrightest(
      listed([bright(27989, "Betelgeuse", {})]),
      p,
    );
    expect(marked).toBe(1);
    expect(unplaced).toBe(0);
    expect(stars[0]).toMatchObject({
      label: "Betelgeuse",
      named: true,
      plotted: -1,
      bpRp: 2.5,
      absoluteG: -6.5,
      bpRpSigma: 0.082,
      absoluteGSigma: 0.29,
    });
    expect(stars[0].distancePc).toBeCloseTo(1000 / 6.55);
  });

  it("puts a star the table holds on its own point, not a second one", async () => {
    const p = await sample();
    const sirius = bright(32349, "Sirius", { nearby_star: { catalog: "cns5", record: "245" } });
    const { stars, marked } = placeBrightest(listed([sirius]), p);
    expect(marked).toBe(0);
    expect(stars[0].plotted).toBe(0);
    expect(stars[0].absoluteG).toBeCloseTo(1.83);
    // A row the diagram can't place (no G, no color) is marked from Hipparcos instead.
    const dark = bright(5, "Dark", { nearby_star: { catalog: "cns5", record: "2194" } });
    expect(placeBrightest(listed([dark]), p).stars[0].plotted).toBe(-1);
  });

  it("marks a star at the API's distance, though Hipparcos's parallax is poor", async () => {
    const p = await sample();
    const literature = { ...fromParallax(2.6, 0.1)!, method: "published_distance" as const };
    const { stars } = placeBrightest(
      listed([bright(26311, "Alnilam", { plx: [1.65, 0.45], distance_from_sun: literature })]),
      p,
    );
    expect(stars[0].distancePc).toBeCloseTo(1000 / 2.6);
    expect(stars[0].parallaxOverError).toBeCloseTo(26);
  });

  it("leaves out a star with no color to place it by, or no distance from the API", async () => {
    const p = await sample();
    const body = listed([
      bright(1, "No color", { color: null }),
      bright(2, "Far", { plx: [1, 0.5] }),
      bright(3, "Negative", { plx: [-0.2, 0.5] }),
    ]);
    expect(placeBrightest(body, p)).toMatchObject({ stars: [], marked: 0, unplaced: 3 });
  });

  it("names by designation a star with no known name, and doesn't write it unasked", async () => {
    const p = await sample();
    const { stars } = placeBrightest(listed([bright(7, null, {}), bright(8, "eps CMa", {})]), p);
    expect(stars.map((s) => [s.label, s.named])).toEqual([
      ["HIP 7", false],
      ["eps CMa", false],
    ]);
  });

  it("filters a marked star by distance and parallax, and one on its point with that point", async () => {
    const p = await sample();
    const brightest = placeBrightest(
      listed([
        bright(27989, "Betelgeuse", {}),
        bright(32349, "Sirius", { nearby_star: { catalog: "cns5", record: "245" } }),
      ]),
      p,
    );
    const shown = (search: Parameters<typeof filtersOf>[0]) => {
      const filters = filtersOf(search);
      return shownBrightest(brightest, filters, visibility(p, filters)).map((s) => s.label);
    };
    expect(shown({})).toEqual(["Betelgeuse", "Sirius"]);
    expect(shown({ d: 100 })).toEqual(["Sirius"]);
    expect(shown({ d: 200 })).toEqual(["Betelgeuse", "Sirius"]);
    // Betelgeuse's parallax is 7.9 times its error.
    expect(shown({ poe: 10 })).toEqual(["Sirius"]);
    expect(brightOfObject(brightest, brightest.stars[0].star.object!.id)?.hip).toBe(27989);
    expect(brightOfObject(brightest, "none")).toBeNull();
  });

  it("writes a name beside its star where there's room, or not at all", () => {
    const first = placeName(300, 200, 60, RECT, []);
    expect(first?.align).toBe("left");
    // The right is taken, so it goes to the left; with every side taken, nowhere.
    const second = placeName(300, 200, 60, RECT, [first!.box]);
    expect(second?.align).toBe("right");
    expect(placeName(300, 200, 60, RECT, [{ x0: 200, x1: 400, y0: 150, y1: 250 }])).toBeNull();
    // At the right edge there's no room to the right.
    expect(placeName(RECT.left + RECT.width - 20, 200, 60, RECT, [])?.align).toBe("right");
  });
});

describe("a search by catalog number", () => {
  it("reads a short number as a HIP number and a long one as a Gaia DR3 source id", () => {
    expect(identifierOf("70890")).toBe("HIP 70890");
    expect(identifierOf(" 0070890 ")).toBe("HIP 70890");
    expect(identifierOf("5853498713190525696")).toBe("Gaia DR3 5853498713190525696");
    // Seven to nine digits is neither.
    expect(identifierOf("1234567")).toBe("1234567");
  });

  it("leaves a name or a designation as typed", () => {
    expect(identifierOf("Proxima Centauri")).toBe("Proxima Centauri");
    expect(identifierOf("HIP 70890")).toBe("HIP 70890");
    expect(identifierOf("61 Cyg")).toBe("61 Cyg");
  });

  it("knows the Gaia source an identifier names", () => {
    expect(gaiaIdOf("Gaia DR3 5853498713190525696")).toBe("5853498713190525696");
    expect(gaiaIdOf("gaia edr3 5853498713190525696")).toBe("5853498713190525696");
    expect(gaiaIdOf("Gaia DR2 5853498713190525696")).toBeNull();
    expect(gaiaIdOf("HIP 70890")).toBeNull();
  });
});
