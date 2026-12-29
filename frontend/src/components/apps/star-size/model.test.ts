import { q } from "@arcosmos/astronomy";
import { describe, expect, it } from "vite-plus/test";
import {
  atAGlance,
  distanceAt,
  looksLikeFrom,
  measuresOf,
  openBand,
  rowAt,
  scaleFor,
  tallest,
  viewOf,
  widthAt,
  type MeasuredStar,
  type RowSpace,
} from "./model";
import { SAME_DISTANCE } from "./rows";

// The rows' stars as the API gave them on 2026-12-20 (Aldebaran's on 2026-12-28), with their radii
// in solar radii.
const STARS: (MeasuredStar & { radius: number })[] = [
  { mas: 20.95, ly: 36.717, radius: 25.357 }, // Arcturus
  { mas: 20.58, ly: 66.645, radius: 45.212 }, // Aldebaran
  { mas: 5.993, ly: 8.601, radius: 1.6992 }, // Sirius
  { mas: 2.606, ly: 862.8, radius: 74.124 }, // Rigel
];

const sameFor = (moved: number) => STARS.map(() => moved);

const SPACES: Record<string, RowSpace> = {
  desktop: { width: 1360, height: 480, slot: 148, gap: 32 },
  short: { width: 1280, height: 250, slot: 148, gap: 32 },
  phone: { width: 370, height: 300, slot: 82, gap: 6 },
  narrow: { width: 240, height: 200, slot: 82, gap: 6 },
};

describe("the stars' widths", () => {
  it("are the measured angles from Earth", () => {
    for (const star of STARS) {
      expect(widthAt(star, SAME_DISTANCE, 0)).toBe(star.mas);
      expect(distanceAt(star, SAME_DISTANCE, 0)).toBe(star.ly);
    }
  });

  it("are in proportion to their radii once all are at one distance", () => {
    const [first, ...rest] = STARS;
    const perRadius = widthAt(first, SAME_DISTANCE, 1) / first.radius;
    for (const star of rest) {
      expect(distanceAt(star, SAME_DISTANCE, 1)).toBeCloseTo(SAME_DISTANCE, 9);
      expect(widthAt(star, SAME_DISTANCE, 1) / star.radius / perRadius).toBeCloseTo(1, 3);
    }
  });

  it("are what a star of that radius subtends from there", () => {
    for (const star of STARS) {
      const across = q(2 * star.radius, "R_sun").to("ly").value;
      const angle = q(across / SAME_DISTANCE, "rad").to("mas").value;
      expect(widthAt(star, SAME_DISTANCE, 1) / angle).toBeCloseTo(1, 3);
    }
  });

  it("halve as the distance doubles", () => {
    const star = STARS[0];
    expect(widthAt(star, star.ly * 2, 1)).toBeCloseTo(star.mas / 2, 9);
  });
});

describe("the row", () => {
  const steps = Array.from({ length: 41 }, (_, i) => i / 40);

  for (const [name, space] of Object.entries(SPACES)) {
    it(`stays in its space all the way, on one scale (${name})`, () => {
      const scale = scaleFor(STARS, SAME_DISTANCE, space);
      expect(scale).toBeGreaterThan(0);
      for (const moved of steps) {
        const row = rowAt(STARS, SAME_DISTANCE, sameFor(moved), scale, space);
        row.forEach((disk, i) => {
          expect(disk.width).toBeCloseTo(widthAt(STARS[i], SAME_DISTANCE, moved) * scale, 9);
          expect(disk.width).toBeLessThanOrEqual(space.height + 1e-6);
          expect(disk.x - disk.width / 2).toBeGreaterThanOrEqual(-1e-3);
          expect(disk.x + disk.width / 2).toBeLessThanOrEqual(space.width + 1e-3);
          if (i > 0) {
            const between = disk.x - disk.width / 2 - (row[i - 1].x + row[i - 1].width / 2);
            expect(between).toBeGreaterThanOrEqual(space.gap - 1e-3);
          }
        });
      }
    });
  }

  it("fills its space: a little larger and it wouldn't fit", () => {
    const space = SPACES.desktop;
    const scale = scaleFor(STARS, SAME_DISTANCE, space) * 1.01;
    const ends = [0, 1].map((m) => rowAt(STARS, SAME_DISTANCE, sameFor(m), scale, space));
    const over = ends.some(
      (row) =>
        row.some((d) => d.width > space.height) ||
        row[0].x - row[0].width / 2 < 0 ||
        row[3].x + row[3].width / 2 > space.width,
    );
    expect(over).toBe(true);
  });

  it("leaves each label its own width where there's room", () => {
    const space = SPACES.phone;
    const scale = scaleFor(STARS, SAME_DISTANCE, space);
    for (const moved of steps) {
      const row = rowAt(STARS, SAME_DISTANCE, sameFor(moved), scale, space);
      row.slice(1).forEach((d, i) => expect(d.x - row[i].x).toBeGreaterThanOrEqual(space.slot));
    }
  });

  it("is drawn standing on its line, in frame heights from the middle", () => {
    const view = viewOf(
      [
        { x: 300, width: 200 },
        { x: 700, width: 20 },
      ],
      [0.5, 0],
      { left: 100, floor: 600 },
      { width: 1000, height: 800 },
    );
    // Its center is at (400, 500): 100 left of the middle and 100 below it.
    expect(view.centers[0][0]).toBeCloseTo(-100 / 800, 12);
    expect(view.centers[0][1]).toBeCloseTo(-100 / 800, 12);
    expect(view.radii[0]).toBeCloseTo(100 / 800, 12);
    // A star with nothing of it showing isn't drawn at all.
    expect(view.shown).toEqual([true, false]);
    expect(view.alpha).toEqual([0.5, 0]);
  });

  it("gives a star that never moves the room it has from Earth alone", () => {
    // From 100 light-years Betelgeuse would look over five times as wide as from here.
    const betelgeuse = [{ mas: 42.49, ly: 562.3 }];
    const space = SPACES.desktop;
    const alone = scaleFor(betelgeuse, SAME_DISTANCE, space, false);
    expect(tallest(betelgeuse, SAME_DISTANCE, alone, false)).toBeCloseTo(space.height, 6);
    expect(scaleFor(betelgeuse, SAME_DISTANCE, space)).toBeLessThan(alone / 5);
  });

  it("knows how tall its tallest star ever is", () => {
    // Rigel from 100 light-years, not Aldebaran from Earth.
    expect(tallest(STARS, SAME_DISTANCE, 1)).toBeCloseTo(widthAt(STARS[3], SAME_DISTANCE, 1), 9);
  });
});

describe("openBand", () => {
  it("is what the steps above and the card below leave", () => {
    const steps = { left: 300, top: 16, right: 1000, bottom: 72 };
    const card = { left: 350, top: 760, right: 950, bottom: 876 };
    expect(openBand([steps, card], 900)).toEqual({ top: 72, bottom: 760 });
    expect(openBand([], 900)).toEqual({ top: 0, bottom: 900 });
  });
});

describe("atAGlance", () => {
  it("keeps as many digits as asked, zeros included", () => {
    expect(atAGlance(5.993, 2)).toBe("6.0");
    expect(atAGlance(0.5155, 2)).toBe("0.52");
    expect(atAGlance(20.95, 2)).toBe("21");
    expect(atAGlance(8.601, 3)).toBe("8.60");
    expect(atAGlance(862.8, 3)).toBe("863");
    expect(atAGlance(99.97, 3)).toBe("100");
    expect(atAGlance(999.9, 3)).toBe("1,000");
    expect(atAGlance(12345, 3)).toBe("12,300");
  });
});

describe("looksLikeFrom", () => {
  it("puts a quarter 239 km away at Arcturus's width", () => {
    expect(looksLikeFrom(20.95, 0.02426)).toBeCloseTo(238.9, 0);
  });
});

describe("measuresOf", () => {
  const measurement = (quantity: string, value: number, unit: string) => ({
    quantity,
    value,
    unit,
  });
  const derived = (method: string, inputs: object[]) => ({
    quantity: "radius",
    value: 25.4,
    unit: "R_sun",
    method,
    inputs,
  });
  const parallax = measurement("parallax", 88.83, "mas");
  const away = { quantity: "distance", value: 11.2575, unit: "pc", inputs: [parallax] };
  const measures = (radius: object, distances: object[]) =>
    measuresOf({ derived: distances } as never, radius as never);

  it("reads the angle and the distance the API's radius came from", () => {
    const width = measurement("angular_diameter_limb_darkened", 20.95, "mas");
    const radius = {
      kind: "derived",
      derived: derived("angular_diameter_and_parallax", [width, parallax]),
    };
    const found = measures(radius, [away]);
    expect(found?.mas).toBe(20.95);
    expect(found?.ly).toBeCloseTo(36.717, 2);
    expect(found?.width).toBe(width);
    expect(found?.distance).toBe(parallax);
    expect(found).toMatchObject({ masError: null, lyError: null });
  });

  it("carries their errors, in the units drawn", () => {
    const width = {
      ...measurement("angular_diameter_limb_darkened", 42.49, "mas"),
      uncertainty: { kind: "symmetric", value: 0.06 },
    };
    const radius = {
      kind: "derived",
      derived: derived("angular_diameter_and_parallax", [width, parallax]),
    };
    const found = measures(radius, [{ ...away, uncertainty: { kind: "symmetric", value: 12 } }]);
    expect(found?.masError).toBe(0.06);
    expect(found?.lyError).toBeCloseTo(39.14, 2);
  });

  it("gives none for an estimated angle, a published radius, or no distance", () => {
    const estimate = measurement("angular_diameter_limb_darkened_estimated", 20.95, "mas");
    const width = measurement("angular_diameter_limb_darkened", 20.95, "mas");
    const from = (input: object) => ({
      kind: "derived",
      derived: derived("", [input, parallax]),
    });
    expect(measures(from(estimate), [away])).toBeNull();
    expect(measures({ kind: "published" }, [away])).toBeNull();
    expect(measures(from(width), [])).toBeNull();
  });
});
