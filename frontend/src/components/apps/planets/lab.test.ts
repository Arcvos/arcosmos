import { describe, expect, it } from "vite-plus/test";
import { check } from "#/components/labs/engine";
import { densityOf, EARTH_DENSITY, JUPITER } from "./data";
import {
  aboveModel,
  aboutOneIn,
  compositionsBetween,
  compositionsBy,
  crossesACurve,
  crossingBelow,
  densityRatio,
  earthsInJupiter,
  layersOf,
  lessDenseThan,
  markComposition,
  massSpread,
  parseLabSearch,
  pickLessDense,
  pointOf,
} from "./lab";
import { compositionOf } from "./models";
import { TEST_LEFT, TEST_PLANETS, testSituation, testSituationWith } from "./testSituation";

describe("the planets lab's state", () => {
  it("reads a step's address, leaving out what it doesn't know", () => {
    expect(
      parseLabSearch({
        show: "planets,models,nonsense",
        after: "classes",
        ring: "55 Cnc e|GJ 1214 b",
        fit: "ringed",
        at: "6,2",
        mark: true,
      }),
    ).toEqual({
      show: "planets,models",
      after: "classes",
      ring: "55 Cnc e|GJ 1214 b",
      fit: "ringed",
      at: "6,2",
      mark: true,
    });
    expect(parseLabSearch({ fit: "everything", at: "six,two", mark: "no" })).toEqual({});
    // The router reads ?at=6 as a number: not a point.
    expect(parseLabSearch({ at: 6 })).toEqual({});
    expect(pointOf("0,2")).toBeNull();
  });

  it("draws a step's own layers, and its `after` ones once it's answered", () => {
    const state = { show: "planets", after: "classes" };
    expect([...layersOf(state, false)]).toEqual(["planets"]);
    expect([...layersOf(state, true)]).toEqual(["planets", "classes"]);
  });
});

describe("the planets' densities", () => {
  it("take Earth's as one Earth mass in a ball of Earth's radius", () => {
    expect(EARTH_DENSITY).toBeCloseTo(5.495, 3);
    const earth = densityOf(
      { value: 1, plus: null, minus: null },
      { value: 1, plus: null, minus: null },
    );
    expect(earth.earths.value).toBe(1);
    expect(earth.earths.error).toBeNull();
    expect(earth.gcm3.value).toBeCloseTo(EARTH_DENSITY, 12);
  });

  it("propagate the larger side of each published error, to first order", () => {
    const d = densityOf(
      { value: 7.99, plus: 0.32, minus: -0.33 },
      { value: 1.875, plus: 0.029, minus: -0.029 },
    );
    expect(d.earths.value).toBeCloseTo(7.99 / 1.875 ** 3, 12);
    const relative = Math.hypot(0.33 / 7.99, (3 * 0.029) / 1.875);
    expect(d.earths.error! / d.earths.value).toBeCloseTo(relative, 9);
  });

  it("give Jupiter the IAU's nominal mass and its mean radius, in Earth's", () => {
    expect(JUPITER.mass).toBeCloseTo(317.83, 2);
    expect(JUPITER.radius).toBeCloseTo(10.961, 3);
    expect(JUPITER.equatorial).toBeCloseTo(11.209, 3);
    // NASA's fact sheet: 1.326 g/cm³, from its mean radius.
    expect(
      densityOf(
        { value: JUPITER.mass, plus: null, minus: null },
        { value: JUPITER.radius, plus: null, minus: null },
      ).gcm3.value,
    ).toBeCloseTo(1.326, 3);
  });
});

describe("the situation's sums", () => {
  const s = testSituation();

  it("count every planet once, those left out by their reasons", () => {
    expect(s.planets).toHaveLength(TEST_PLANETS.length);
    expect(s.left).toEqual(TEST_LEFT);
    expect(s.total).toBe(TEST_PLANETS.length + Object.values(TEST_LEFT).reduce((a, b) => a + b));
    expect(s.byMethod).toEqual({ radial_velocity: 4, transit: 12 });
    const by = compositionsBy(s, 10);
    expect(by.above.total + by.below.total).toBe(s.planets.length);
    expect(compositionsBetween(s, 2.6, 2.8).total).toBe(3);
  });

  it("compare Jupiter with Earth, and planets with each other", () => {
    expect(earthsInJupiter(s)).toBeCloseTo(JUPITER.radius ** 3, 9);
    expect(densityRatio(s, "Jupiter", "Earth")).toBeCloseTo(JUPITER.mass / JUPITER.radius ** 3, 12);
    expect(densityRatio(s, "55 Cnc e", "GJ 1214 b")).toBeCloseTo(2.942, 3);
    expect(densityRatio(s, "55 Cnc e", "No such planet")).toBeNull();
    expect(
      lessDenseThan(s, 1)
        .map((p) => p.name)
        .sort(),
    ).toEqual(["HD 189733 b", "HD 209458 b", "Kepler-11 e", "Kepler-51 b", "WASP-17 b"]);
    expect(aboveModel(s, "hydrogen").map((p) => p.name)).toContain("Kepler-51 b");
    expect(massSpread(s, 2.6, 2.8, 0.25)).toEqual({ count: 3, least: 5.12, most: 24.5 });
    expect(aboutOneIn(1604, 6464)).toBe("about one in four");
    expect(aboutOneIn(5, 6)).toBeNull();
  });
});

describe("the planets lab's tasks", () => {
  const task = pickLessDense(1, "water", "Click a planet less dense than water.");

  it("check a pick against its density", () => {
    const picked = (name: string) => check(task, null, testSituationWith({}, { picked: name }));
    expect(picked("HD 209458 b")).toMatchObject({
      verdict: "correct",
      feedback:
        "HD 209458 b: 232.0159 Earth masses and 15.58051 times Earth's width, so 0.337 g/cm³, less dense than water (1 g/cm³).",
    });
    expect(picked("Earth")).toMatchObject({
      verdict: "incorrect",
      data: { group: "Picked Earth" },
    });
    expect(check(task, null, testSituation())).toEqual({
      problem: "Pick a planet first: click one, or use Pick with the keyboard.",
    });
  });

  it("check marks against the ringed planets of a composition, in any order", () => {
    const sort = markComposition("between", "Mark the planets in between.");
    const state = { ring: "Kepler-10 c|TOI-270 d|GJ 1214 b" };
    const marking = (marked: string[]) => check(sort, null, testSituationWith(state, { marked }));
    expect(marking(["TOI-270 d", "Kepler-10 c"])).toMatchObject({
      verdict: "correct",
      feedback:
        "Kepler-10 c and TOI-270 d all lie between the rock and water curves: they need something lighter than rock, such as water or a thin layer of gas.",
    });
    expect(marking(["Kepler-10 c", "GJ 1214 b"])).toMatchObject({
      verdict: "incorrect",
      feedback:
        "GJ 1214 b lies above the water curve. A ringed planet between the rock and water curves isn't marked. Choose a planet again to unmark it.",
    });
    expect(check(sort, null, testSituation())).toEqual({
      problem: "The ringed planets are still loading.",
    });
  });

  it("refuse a planet marked that isn't ringed, however it lies", () => {
    const sort = markComposition("rock", "Mark the planets rock and iron alone could make.");
    const state = { ring: "Kepler-93 b|Kepler-10 c" };
    // Kepler-10 b lies between the iron and rock curves too, but it isn't ringed.
    const marked = ["Kepler-93 b", "Kepler-10 b"];
    expect(check(sort, null, testSituationWith(state, { marked }))).toMatchObject({
      verdict: "incorrect",
      feedback: "Kepler-10 b isn't one of the ringed planets. Choose a planet again to unmark it.",
    });
  });
});

describe("a planet's errors against the curves", () => {
  it("count where the densest and least dense values its errors allow are sorted otherwise", () => {
    const s = testSituation();
    const named = (name: string) => s.planets.find((p) => p.name === name)!;
    // TOI-270 d, 4.2 ± 0.16 Earth masses and 2.00 ± 0.05 radii, is between the curves either way.
    expect(crossesACurve(named("TOI-270 d"))).toBe(false);
    // Kepler-51 b, 2.1 +1.5 −0.8 Earth masses, is far above the water curve either way.
    expect(crossesACurve(named("Kepler-51 b"))).toBe(false);
    // Kepler-10 b, 3.24 ± 0.32 Earth masses and 1.47 +0.03 −0.02 radii, is just under the rock
    // curve as published, and above it at its least massive and widest.
    expect(named("Kepler-10 b").composition).toBe("rock");
    expect(compositionOf(3.24 - 0.32, 1.47 + 0.03)).toBe("between");
    expect(crossesACurve(named("Kepler-10 b"))).toBe(true);
    expect(crossingBelow(s, 10)).toBe(
      s.planets.filter((p) => p.mass.value <= 10 && crossesACurve(p)).length,
    );
  });
});
