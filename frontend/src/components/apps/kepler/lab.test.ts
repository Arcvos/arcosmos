import { describe, expect, it } from "vite-plus/test";
import {
  cubeOverSquare,
  cubeOverSquareText,
  isLog,
  largestDifference,
  markedOf,
  markedWith,
  meanMass,
  parseLabSearch,
  percentError,
  planetOf,
  isProblem,
  situationOf,
  spread,
  starRadiiOut,
  valuesFrom,
  withSun,
  yearAt,
  years,
} from "./lab";
import { along, axisOver, openBand, positionAt, reachOf, secondsPerDay, ticksOf } from "./plot";
import type { SystemAnswer } from "#/server/system-answer";
import { shownSituation } from "./testSituation";

const SHOWN = shownSituation();

/** A system as the API answers it, trimmed to what the situation reads, `noYear` a planet with none. */
function system(star: string, planets: string[], noYear?: string): SystemAnswer {
  const measured = (quantity: string, value: number, unit: string) => ({
    quantity,
    value,
    unit,
    uncertainty: null,
    limit: null,
    source: { catalog: "test" },
    reference: null,
  });
  const object = { id: star, canonical_name: star, object_type: "star" };
  return {
    data: {
      system: null,
      stars: [
        {
          object,
          measurements: [],
          planets: planets.map((label, i) => ({
            id: label,
            canonical_name: star === "Sun" ? label : `${star} ${label}`,
            object_type: "planet",
            measurements: [
              measured("semi_major_axis", i + 1, "AU"),
              ...(label === noYear ? [] : [measured("orbital_period", (i + 1) ** 1.5, "yr")]),
            ],
          })),
        },
      ],
      system_planets: [],
    },
    metadata: { target: object },
  } as unknown as SystemAnswer;
}

describe("the Kepler instrument's state", () => {
  it("reads what an address holds, and only that", () => {
    expect(parseLabSearch({})).toEqual({ orbits: "host", plot: "none" });
    expect(parseLabSearch({ orbits: "sun", plot: "both", after: "lines", marked: "b,c" })).toEqual({
      orbits: "sun",
      plot: "both",
      after: "lines",
      marked: "b,c",
    });
    expect(parseLabSearch({ orbits: "moon", plot: 3, after: "all", marked: " " })).toEqual({
      orbits: "host",
      plot: "none",
    });
  });

  it("says which plots step by tens and hold the Sun's planets", () => {
    expect([isLog("linear"), isLog("log"), isLog("both"), isLog("lines")]).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect([withSun("log"), withSun("both"), withSun("lines")]).toEqual([false, true, true]);
  });

  it("fills the plot a planet at a time, in the star's order", () => {
    const order = ["b", "c", "d"];
    expect(markedOf({})).toBeNull();
    expect(markedOf({ marked: "none" })).toEqual([]);
    expect(markedWith({ marked: "none" }, "c", order)).toBe("c");
    expect(markedWith({ marked: "c" }, "b", order)).toBe("b,c");
    // A planet already on it stays.
    expect(markedWith({ marked: "b,c" }, "c", order)).toBe("b,c");
    expect(markedWith({ marked: "none" }, "Mars", order)).toBe("none");
  });
});

describe("what the Kepler instrument works out", () => {
  it("finds a planet by its label, or the Sun's by its name", () => {
    expect(planetOf(SHOWN, "f").name).toBe("TRAPPIST-1 f");
    expect(planetOf(SHOWN, "Mars").au.value).toBe(1.52371034);
    expect(() => planetOf(SHOWN, "z")).toThrow();
  });

  it("says whether the mass and every distance are one paper's", () => {
    expect(valuesFrom(SHOWN, "Agol et al. 2021")).toBe(true);
    expect(valuesFrom(SHOWN, "Someone et al. 2027")).toBe(false);
    const { host, planets } = SHOWN;
    expect(valuesFrom({ ...SHOWN, host: { ...host, mass: null } }, "Agol et al. 2021")).toBe(false);
    const mixed = planets.map((p, i) => (i ? p : { ...p, sources: { ...p.sources, au: "X" } }));
    expect(valuesFrom({ ...SHOWN, planets: mixed }, "Agol et al. 2021")).toBe(false);
  });

  it("gives a reason, not an error, when a planet the activity names is missing", () => {
    const answers = { host: system("TRAPPIST-1", ["b", "c"]), sun: system("Sun", ["Mars"]) };
    const made = situationOf(answers, {}, { host: ["b", "c"], sun: ["Mars"] });
    expect(isProblem(made)).toBe(false);
    const short = situationOf(answers, {}, { host: ["b", "f"], sun: ["Mars", "Mercury"] });
    expect(short).toEqual({
      title: "Some of this activity's planets are missing",
      text: expect.stringContaining("no distance and year for TRAPPIST-1 f, Mercury right now"),
    });
    // A planet with a distance and no year is missing too.
    const noYear = { ...answers, host: system("TRAPPIST-1", ["b", "c", "f"], "f") };
    expect(isProblem(situationOf(noYear, {}, { host: ["f"], sun: [] }))).toBe(true);
    // An activity that names none takes what there is.
    expect(isProblem(situationOf(answers, {}))).toBe(false);
  });

  it("turns a year into years, its error with it", () => {
    const earth = years(SHOWN, planetOf(SHOWN, "Earth"));
    expect(earth.value).toBeCloseTo(1.0000174, 9);
    expect(earth.error).toBeNull();
    const b = years(SHOWN, planetOf(SHOWN, "b"));
    expect(b.error! / b.value).toBeCloseTo(0.000006 / 1.510826, 12);
  });

  it("gives a³ ÷ P² with its error, to first order", () => {
    const f = planetOf(SHOWN, "f");
    const { value, error } = cubeOverSquare(SHOWN, f);
    expect(value).toBeCloseTo(0.08973, 5);
    // Nearly all the distance's: three times its 0.86%.
    expect(error! / value).toBeCloseTo((3 * 0.00033) / 0.03849, 4);
    expect(cubeOverSquareText(SHOWN, f)).toBe("0.0897 ± 0.0023");
    // The Sun's planets have no errors, so four digits.
    expect(cubeOverSquareText(SHOWN, planetOf(SHOWN, "Jupiter"))).toBe("1.001");
  });

  it("compares the planets with the star's published mass", () => {
    const [least, most] = spread(SHOWN, "host");
    expect(least).toBeCloseTo(0.08969, 5);
    expect(most).toBeCloseTo(0.08987, 5);
    expect(largestDifference(SHOWN)).toBeCloseTo(0.12, 2);
    expect(percentError(SHOWN.host.mass!)).toBeCloseTo(2.56, 2);
    expect(percentError({ value: 1, error: null })).toBeNaN();
    expect(largestDifference({ ...SHOWN, host: { ...SHOWN.host, mass: null } })).toBeNull();
    expect(meanMass(SHOWN, "sun")).toBeCloseTo(1, 3);
  });

  it("puts a planet in its star's radii, and finds the year at a distance", () => {
    expect(starRadiiOut(SHOWN, "b")).toBeCloseTo(20.8, 1);
    // Kepler's law through the Sun's planets gives Earth's year at 1 AU.
    expect(yearAt(SHOWN, 1, "sun")).toBeCloseTo(365.25, 0);
  });
});

describe("the Kepler instrument's drawing", () => {
  it("runs the innermost planet around in a few seconds", () => {
    const b = planetOf(SHOWN, "b");
    expect(secondsPerDay(SHOWN.planets) * b.days.value).toBeCloseTo(3, 9);
  });

  it("keeps each planet on its orbit, back where it began after a year", () => {
    const mars = planetOf(SHOWN, "Mars");
    const start = positionAt(mars, 3, 0);
    const later = positionAt(mars, 3, mars.days.value);
    expect(later.x).toBeCloseTo(start.x, 9);
    expect(later.y).toBeCloseTo(start.y, 9);
    for (const days of [0, 100, 400]) {
      const { x, y } = positionAt(mars, 3, days);
      const r = Math.hypot(x, y);
      expect(r).toBeGreaterThanOrEqual(mars.au.value * (1 - mars.e) - 1e-9);
      expect(r).toBeLessThanOrEqual(mars.au.value * (1 + mars.e) + 1e-9);
    }
    expect(reachOf(SHOWN.sun.slice(0, 4))).toBeCloseTo(1.52371034 * (1 + 0.0933941), 9);
  });

  it("makes axes that hold every value", () => {
    const linear = axisOver([1.5, 18.8], false);
    expect(linear.min).toBe(0);
    expect(linear.max).toBeGreaterThan(18.8);
    expect(ticksOf(linear).every((t) => t.label !== null)).toBe(true);
    const log = axisOver([0.0115, 30], true);
    expect(log).toEqual({ log: true, min: 0.001, max: 100 });
    expect(
      ticksOf(log)
        .filter((t) => t.label)
        .map((t) => t.label),
    ).toEqual(["0.001", "0.01", "0.1", "1", "10", "100"]);
    expect(along(log, 1)).toBeCloseTo(0.6, 9);
  });

  it("finds the band the lab's pieces leave free", () => {
    const pieces = [
      { left: 0, right: 100, top: 10, bottom: 60 },
      { left: 0, right: 100, top: 380, bottom: 400 },
    ];
    expect(openBand(pieces, 400)).toEqual({ top: 60, bottom: 380 });
  });
});
