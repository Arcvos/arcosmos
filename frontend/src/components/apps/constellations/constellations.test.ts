import { describe, expect, it } from "vite-plus/test";
import {
  LABEL,
  MARGIN,
  MAX_PIXELS_PER_DEGREE,
  MIN_FOCUS_WIDTH,
  SIDE_SCALE,
  basisOf,
  carouselLayout,
  fit,
  placeLabels,
  project,
  scaleBar,
  separation,
  skyCenter,
  skyExtent,
  starRadius,
  starTint,
  unproject,
  type Disc,
} from "./chart";
import { FIGURES } from "./figures";
import { designationLabel, isProperName, starLabel } from "./names";
import { galactic, glowOf, GLOW_MOST, mapPixel, sampleSky, seeded, skyGrid, tilesOf } from "./sky";

const BETELGEUSE = { ra: 88.79293899, dec: 7.40706399 };
const RIGEL = { ra: 78.63446707, dec: -8.20163836 };
const POLARIS = { ra: 37.95456067, dec: 89.26410897 };

describe("the figures", () => {
  it("are twenty, each under its own key", () => {
    expect(FIGURES).toHaveLength(20);
    expect(new Set(FIGURES.map((f) => f.key)).size).toBe(20);
  });

  it("join every star, by lines between two different stars of the figure", () => {
    for (const f of FIGURES) {
      expect(new Set(f.stars.map((s) => s.id)).size, f.name).toBe(f.stars.length);
      const joined = new Set(f.lines.flat());
      expect(joined.size, f.name).toBe(f.stars.length);
      for (const [a, b] of f.lines) {
        expect(a, f.name).not.toBe(b);
        expect(f.stars[a], f.name).toBeDefined();
        expect(f.stars[b], f.name).toBeDefined();
      }
    }
  });

  it("give every star a naked-eye magnitude", () => {
    for (const s of FIGURES.flatMap((f) => f.stars)) {
      expect(s.mag, s.id).toBeGreaterThan(-2);
      expect(s.mag, s.id).toBeLessThan(6);
    }
  });
});

describe("names", () => {
  it("writes Bayer designations with their Greek letter", () => {
    expect(designationLabel("alf Ori")).toBe("α Ori");
    expect(designationLabel("mu. UMa")).toBe("μ UMa");
    expect(designationLabel("mu.01 Sco")).toBe("μ¹ Sco");
    expect(designationLabel("del02 Lyr")).toBe("δ² Lyr");
    expect(designationLabel("ksi Peg")).toBe("ξ Peg");
  });

  it("leaves other designations alone", () => {
    expect(designationLabel("23 UMa")).toBe("23 UMa");
    expect(designationLabel("109 Vir")).toBe("109 Vir");
  });

  it("knows every Greek letter the figures use", () => {
    for (const s of FIGURES.flatMap((f) => f.stars)) {
      if (/^\d/.test(s.id)) continue;
      expect(designationLabel(s.id), s.id).not.toBe(s.id);
    }
  });

  it("tells a proper name from a designation", () => {
    for (const name of ["Betelgeuse", "Mizar A", "Kaus Australis", "Barnard's star"]) {
      expect(isProperName(name), name).toBe(true);
    }
    for (const name of ["ups UMa", "GJ 3559 A", "109 Vir", "alf01 Cru", "HD 10700", "pi. Sco"]) {
      expect(isProperName(name), name).toBe(false);
    }
  });

  it("labels a star by its proper name, else its designation", () => {
    expect(starLabel("Betelgeuse", "alf Ori")).toBe("Betelgeuse");
    expect(starLabel("GJ 3559 A", "23 UMa")).toBe("23 UMa");
    expect(starLabel("ups UMa", "ups UMa")).toBe("υ UMa");
    expect(starLabel(null, "eta UMi")).toBe("η UMi");
  });
});

describe("the sky", () => {
  it("measures the angle between two stars", () => {
    expect(separation(BETELGEUSE, RIGEL)).toBeCloseTo(18.6, 1);
    expect(separation(BETELGEUSE, BETELGEUSE)).toBeCloseTo(0, 4);
  });

  it("finds the middle across the wrap of right ascension", () => {
    const center = skyCenter([
      { ra: 359, dec: 10 },
      { ra: 1, dec: 10 },
    ]);
    expect(Math.min(center.ra, 360 - center.ra)).toBeCloseTo(0, 6);
    expect(center.dec).toBeCloseTo(10, 1);
  });

  it("gives the widest angle of a set", () => {
    expect(skyExtent([BETELGEUSE, RIGEL, { ra: 83, dec: -1 }])).toBeCloseTo(18.6, 1);
  });
});

describe("the projection", () => {
  it("puts north up and east to the left", () => {
    const center = { ra: 80, dec: 0 };
    const [north, east] = project(
      [
        { ra: 80, dec: 5 },
        { ra: 85, dec: 0 },
      ],
      center,
    );
    expect(north.y).toBeLessThan(0);
    expect(north.x).toBeCloseTo(0, 6);
    expect(east.x).toBeLessThan(0);
    expect(east.y).toBeCloseTo(0, 6);
  });

  it("keeps small angles true, in degrees", () => {
    const [a, b] = project([BETELGEUSE, RIGEL], skyCenter([BETELGEUSE, RIGEL]));
    // Stereographic: within a fraction of a percent this close to the center.
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(18.6, 0);
  });

  it("holds together at the pole", () => {
    const around = [POLARIS, { ra: 222.7, dec: 74.2 }, { ra: 230.2, dec: 71.8 }];
    for (const p of project(around, skyCenter(around))) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(Math.hypot(p.x, p.y)).toBeLessThan(20);
    }
  });
});

describe("the fit", () => {
  const size = { width: 900, height: 600 };

  it("centers the figure and keeps it inside the margins", () => {
    const { points } = fit(
      [
        { x: -10, y: -8 },
        { x: 10, y: 8 },
        { x: 2, y: 0 },
      ],
      size,
    );
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(MARGIN.x - 1e-6);
      expect(p.x).toBeLessThanOrEqual(size.width - MARGIN.x + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(MARGIN.top - 1e-6);
      expect(p.y).toBeLessThanOrEqual(size.height - MARGIN.bottom + 1e-6);
    }
    expect((points[0].x + points[1].x) / 2).toBeCloseTo(size.width / 2, 6);
    // Above the middle: the constellation's name goes under the figure.
    expect((points[0].y + points[1].y) / 2).toBeCloseTo(
      (MARGIN.top + size.height - MARGIN.bottom) / 2,
      6,
    );
  });

  it("doesn't blow a small figure up to fill the screen", () => {
    const { scale } = fit(
      [
        { x: -1, y: -1 },
        { x: 1, y: 1 },
      ],
      size,
    );
    expect(scale).toBe(MAX_PIXELS_PER_DEGREE);
  });
});

describe("how a star is drawn", () => {
  it("is larger the brighter it is, within bounds", () => {
    expect(starRadius(-1.46)).toBeGreaterThan(starRadius(1));
    expect(starRadius(1)).toBeGreaterThan(starRadius(3));
    expect(starRadius(9)).toBe(2.2);
    expect(starRadius(-5)).toBe(8.2);
  });

  it("is blue when hot, orange when cool, and white without a color", () => {
    const channels = (color: string) => color.match(/\d+/g)!.map(Number);
    const [hotRed, , hotBlue] = channels(starTint(-0.2));
    const [coolRed, , coolBlue] = channels(starTint(1.8));
    expect(hotBlue).toBeGreaterThan(hotRed);
    expect(coolRed).toBeGreaterThan(coolBlue);
    expect(starTint(-3)).toBe(starTint(-0.3));
    expect(starTint(9)).toBe(starTint(2));
    expect(starTint(null)).toMatch(/^rgb/);
  });
});

describe("the names' places", () => {
  const size = { width: 600, height: 400 };

  it("puts a lone star's name to its right", () => {
    const disc: Disc = { x: 300, y: 200, r: 4 };
    const [place] = placeLabels([disc], ["Vega"], [], size);
    expect(place?.anchor).toBe("start");
    expect(place?.x).toBeCloseTo(disc.x + disc.r + LABEL.gap, 6);
    expect(place?.y).toBeCloseTo(disc.y, 6);
  });

  it("moves a name off a line and off the chart's edge", () => {
    const a: Disc = { x: 560, y: 200, r: 4 };
    const b: Disc = { x: 300, y: 200, r: 4 };
    const [first, second] = placeLabels([a, b], ["Betelgeuse", "Rigel"], [[0, 1]], size);
    // To the right of `a` is off the chart, to its left lies the line.
    expect(first?.box.x1).toBeLessThanOrEqual(size.width);
    expect(first?.anchor).toBe("middle");
    expect(second?.anchor).not.toBe("start");
  });

  it("keeps two close stars' names apart", () => {
    const places = placeLabels(
      [
        { x: 300, y: 200, r: 4 },
        { x: 300, y: 212, r: 3 },
      ],
      ["Mizar", "Alcor"],
      [],
      size,
    );
    const [p, q] = places.map((place) => place!.box);
    const apart = p.x1 <= q.x0 || q.x1 <= p.x0 || p.y1 <= q.y0 || q.y1 <= p.y0;
    expect(apart).toBe(true);
  });

  it("keeps a name out of a box it's told to avoid", () => {
    const disc: Disc = { x: 300, y: 200, r: 4 };
    const right = { x0: 305, y0: 180, x1: 600, y1: 220 };
    const [place] = placeLabels([disc], ["Propus"], [], size, [right]);
    expect(place?.anchor).toBe("end");
  });

  it("skips a star that wasn't placed", () => {
    expect(placeLabels([null], ["Lost"], [], size)).toEqual([null]);
  });
});

describe("the scale bar", () => {
  it("is a round angle that fits", () => {
    expect(scaleBar(20)).toEqual({ degrees: 5, pixels: 100 });
    expect(scaleBar(64)).toEqual({ degrees: 1, pixels: 64 });
    expect(scaleBar(5)).toEqual({ degrees: 20, pixels: 100 });
  });
});

describe("the carousel", () => {
  const none = { top: 0, right: 0, bottom: 0, left: 0 };

  it("puts the focused figure in the middle of the frame, beside the panel", () => {
    const size = { width: 1450, height: 760 };
    const { focus, side } = carouselLayout(size, { ...none, left: 368, right: 56 });
    expect(focus.x).toBe(368);
    expect(focus.x + focus.width / 2).toBeCloseTo(size.width / 2, 6);
    expect(focus.height).toBe(size.height);
    // The neighbors sit evenly either side, in the middle of what's left.
    expect(side.left).toBeCloseTo(-side.right, 6);
    expect(focus.x + focus.width / 2 + side.left).toBeCloseTo(focus.x / 2, 6);
    expect(side.scale).toBe(SIDE_SCALE);
    expect(side.down).toBeGreaterThan(0);
  });

  it("keeps room for the neighbors when no panel takes any", () => {
    const { focus } = carouselLayout({ width: 1000, height: 600 }, none);
    expect(focus.x).toBe(200);
    expect(focus.width).toBe(600);
  });

  it("gives up the middle where the panel leaves too little of it", () => {
    const size = { width: 900, height: 700 };
    const { focus } = carouselLayout(size, { ...none, left: 368 });
    expect(size.width - 2 * 368).toBeLessThan(MIN_FOCUS_WIDTH);
    expect(focus.x).toBe(368);
    expect(focus.x + focus.width).toBe(size.width - 180);
  });

  it("leaves slivers of the neighbors on a phone, between the bands", () => {
    const size = { width: 400, height: 800 };
    const { focus, side } = carouselLayout(size, { ...none, top: 240, bottom: 180 });
    expect(focus).toEqual({ x: 28, y: 240, width: 344, height: 380 });
    expect(side.down).toBe(0);
    expect(side.scale).toBe(0.2);
  });
});

describe("the sky behind", () => {
  const RAD = Math.PI / 180;
  const direction = (ra: number, dec: number): [number, number, number] => [
    Math.cos(dec * RAD) * Math.cos(ra * RAD),
    Math.cos(dec * RAD) * Math.sin(ra * RAD),
    Math.sin(dec * RAD),
  ];

  it("inverts the chart's projection", () => {
    const center = skyCenter([BETELGEUSE, RIGEL]);
    const [p] = project([RIGEL], center);
    const v = unproject(p.x, p.y, basisOf(center));
    const back = direction(RIGEL.ra, RIGEL.dec);
    for (const axis of [0, 1, 2]) expect(v[axis]).toBeCloseTo(back[axis], 9);
  });

  it("knows where the Galaxy's center and north pole are", () => {
    const center = galactic(direction(266.40499, -28.93617));
    expect(center.l).toBeCloseTo(0, 2);
    expect(center.b).toBeCloseTo(0, 2);
    expect(galactic(direction(192.85948, 27.12825)).b).toBeCloseTo(90, 2);
    // Deneb lies in the Milky Way, at l = 84.3, b = +2.0.
    const deneb = galactic(direction(310.35798, 45.28034));
    expect(deneb.l).toBeCloseTo(84.3, 1);
    expect(deneb.b).toBeCloseTo(2.0, 1);
  });

  it("puts l = 0 in the middle of the map, growing to the left, north at the top", () => {
    expect(mapPixel(0, 0)).toEqual({ x: 1024, y: 512 });
    expect(mapPixel(90, 0).x).toBe(512);
    expect(mapPixel(-90, 0).x).toBe(1536);
    expect(mapPixel(0, 90).y).toBe(0);
  });

  it("looks from each cell of the frame to the map, the chart's center where it is drawn", () => {
    const view = {
      center: { ra: 266.40499, dec: -28.93617 },
      scale: 20,
      origin: { x: 0, y: 0 },
      at: { x: 102, y: 62 },
    };
    const grid = skyGrid(view, { width: 200, height: 120 }, 4);
    expect([grid.width, grid.height]).toEqual([50, 30]);
    // The cell around (102, 62) looks at the Galaxy's center.
    const n = 15 * grid.width + 25;
    expect(grid.xs[n]).toBeCloseTo(1024, 0);
    expect(grid.ys[n]).toBeCloseTo(512, 0);
    // That is where four tiles meet.
    expect(tilesOf(grid)).toEqual([1, 2, 5, 6]);
  });

  it("reads the map between its pixels, and dark where a tile is missing", () => {
    const tile = new Uint8Array(512 * 512);
    tile[0] = 255;
    const grid = {
      width: 2,
      height: 1,
      step: 4,
      xs: new Float32Array([0.5, 1]),
      ys: new Float32Array([0.5, 0.5]),
    };
    const [at, half] = sampleSky(grid, new Map([[0, tile]]));
    expect(at).toBeCloseTo(1, 6);
    expect(half).toBeCloseTo(0.5, 6);
    expect([...sampleSky(grid, new Map())]).toEqual([0, 0]);
  });

  it("glows only for the Milky Way, and never brightly", () => {
    expect(glowOf(0.05)).toBe(0);
    expect(glowOf(0.3)).toBeGreaterThan(glowOf(0.15));
    expect(glowOf(1)).toBe(GLOW_MOST);
  });

  it("scatters the same points for the same constellation", () => {
    const a = seeded("orion");
    const b = seeded("orion");
    const c = seeded("lyra");
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect([c(), c(), c()]).not.toEqual(first);
    for (const value of first) expect(value >= 0 && value < 1).toBe(true);
  });
});
