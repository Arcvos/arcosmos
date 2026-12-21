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
  spread,
  starRadiiOut,
  withSun,
  yearAt,
  years,
} from "./lab";
import { along, axisOver, openBand, positionAt, reachOf, secondsPerDay, ticksOf } from "./plot";
import { shownSituation } from "./testSituation";

const SHOWN = shownSituation();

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
