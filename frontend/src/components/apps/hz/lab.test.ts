import { describe, expect, it } from "vite-plus/test";
import type { Checked, Problem, Question } from "#/components/labs/engine";
import {
  edgeStarlight,
  inZone,
  parseLabSearch,
  pickAllInZone,
  pickByRules,
  pickInZone,
  RULES,
  selectZone,
  SUN_ZONE,
  type Situation,
} from "./lab";
import {
  chartSituation,
  counts,
  markedIn,
  picked,
  SOLAR_SYSTEM,
  systemSituation,
  TRAPPIST_1,
} from "./testSituation";

/** A task's verdict on a situation, or its problem. */
function run(question: Question<Situation>, s: Situation): Checked | Problem {
  if (question.kind !== "task") throw new Error("Not a task.");
  return question.check(s);
}

const verdict = (result: Checked | Problem) => ("verdict" in result ? result.verdict : null);
/** The kind of answer it was, as a class's results count it. */
const group = (result: Checked | Problem) => ("verdict" in result ? result.data?.group : null);

describe("the habitable zone lab's state", () => {
  it("reads the chart's search and the system view's", () => {
    expect(
      parseLabSearch({
        q: "TRAPPIST-1",
        sizes: "rocky",
        view: "system",
        sun: true,
        zone: "false",
        star: "K5V",
        compare: "TRAPPIST-1 e",
        nothing: 1,
      }),
    ).toEqual({
      q: "TRAPPIST-1",
      sizes: "rocky",
      view: "system",
      sun: true,
      zone: false,
      star: "K5V",
      compare: "TRAPPIST-1 e",
    });
    // Anything but the system view is the chart, which leaves `view` out.
    expect(parseLabSearch({ view: "chart" })).toEqual({});
  });
});

describe("the zone a lab asks about", () => {
  it("holds the conservative zone inside the optimistic one", () => {
    expect(inZone("conservative", "conservative")).toBe(true);
    expect(inZone("conservative", "optimistic")).toBe(true);
    expect(inZone("optimisticInner", "conservative")).toBe(false);
    expect(inZone("optimisticOuter", "optimistic")).toBe(true);
    expect(inZone("interior", "optimistic")).toBe(false);
  });

  it("puts the Sun's zone where Kopparapu et al. 2014 put it", () => {
    expect(SUN_ZONE.distance.runawayGreenhouse).toBeCloseTo(0.951, 3);
    expect(SUN_ZONE.distance.maximumGreenhouse).toBeCloseTo(1.677, 3);
    // A cooler star's inner edge takes less starlight.
    expect(edgeStarlight("runawayGreenhouse", 3000)).toBeLessThan(
      edgeStarlight("runawayGreenhouse", 5772),
    );
  });

  it("places the Sun's planets and TRAPPIST-1's", () => {
    const place = (system: typeof SOLAR_SYSTEM) =>
      Object.fromEntries(system.planets.map((p) => [p.name, p.place]));
    expect(place(SOLAR_SYSTEM)).toMatchObject({
      Venus: "interior",
      Earth: "conservative",
      Mars: "conservative",
      Jupiter: "exterior",
    });
    expect(TRAPPIST_1.clamped).toBe(true);
    expect(place(TRAPPIST_1)).toMatchObject({
      "TRAPPIST-1 d": "optimisticInner",
      "TRAPPIST-1 e": "conservative",
      "TRAPPIST-1 f": "conservative",
      "TRAPPIST-1 g": "conservative",
      "TRAPPIST-1 h": "exterior",
    });
  });
});

describe("a pick in the zone", () => {
  const question = pickInZone("conservative", "Click a planet in the zone.");

  it("asks for a pick first", () => {
    expect(run(question, chartSituation())).toHaveProperty("problem");
  });

  it("is right for a planet in the zone, and says where a wrong one lies", () => {
    const earthLike = picked({ name: "Twin", starlight: 0.9, temperature: 5600 });
    expect(verdict(run(question, chartSituation({ picks: [earthLike] })))).toBe("correct");
    const hot = picked({ name: "Hot", starlight: 30, temperature: 5600 });
    const result = run(question, chartSituation({ picks: [hot] }));
    expect(verdict(result)).toBe("incorrect");
    expect("feedback" in result && result.feedback).toContain("too much starlight");
    expect(group(result)).toBe("Picked a planet too close to its star");
  });

  it("checks the last pick", () => {
    const earth = markedIn(SOLAR_SYSTEM, "Earth");
    const venus = markedIn(SOLAR_SYSTEM, "Venus");
    expect(verdict(run(question, chartSituation({ picks: [venus, earth] })))).toBe("correct");
    expect(verdict(run(question, chartSituation({ picks: [earth, venus] })))).toBe("incorrect");
  });
});

describe("every planet in the zone, marked", () => {
  const question = pickAllInZone("conservative", "Mark every planet in the zone.");

  it("is right for exactly the planets in the zone", () => {
    expect(verdict(run(question, systemSituation(SOLAR_SYSTEM, ["Earth", "Mars"])))).toBe(
      "correct",
    );
    expect(verdict(run(question, systemSituation(SOLAR_SYSTEM, ["Mars", "Earth"])))).toBe(
      "correct",
    );
    // Whichever was marked first, it's the same answer.
    const marks = (names: string[]) => group(run(question, systemSituation(SOLAR_SYSTEM, names)));
    expect(marks(["Mars", "Earth"])).toBe("Marked Earth and Mars");
    expect(marks(["Earth", "Mars"])).toBe(marks(["Mars", "Earth"]));
    const trappist = ["TRAPPIST-1 e", "TRAPPIST-1 f", "TRAPPIST-1 g"];
    expect(verdict(run(question, systemSituation(TRAPPIST_1, trappist)))).toBe("correct");
  });

  it("says what is missing and what is extra", () => {
    const missing = run(question, systemSituation(SOLAR_SYSTEM, ["Earth"]));
    expect(verdict(missing)).toBe("incorrect");
    expect("feedback" in missing && missing.feedback).toContain("isn't marked");
    expect("feedback" in missing && missing.feedback).toContain("AU from the Sun");
    const extra = run(question, systemSituation(SOLAR_SYSTEM, ["Venus", "Earth", "Mars"]));
    expect(verdict(extra)).toBe("incorrect");
    expect("feedback" in extra && extra.feedback).toContain("Venus lies outside");
  });

  it("asks for marks, and waits for the system", () => {
    expect(run(question, systemSituation(SOLAR_SYSTEM))).toHaveProperty("problem");
    expect(run(question, { ...systemSituation(SOLAR_SYSTEM), system: null })).toHaveProperty(
      "problem",
    );
  });
});

describe("a box around a group", () => {
  const question = selectZone(
    { model: "optimistic", sizes: ["rocky"], group: "rocky planets in the optimistic zone" },
    "Draw a box around them.",
  );
  const box = (rocky: number, others: number) =>
    counts({
      rocky: [rocky, 0, rocky],
      between: [others, 0, 0],
      giant: [0, 0, 0],
      unmeasured: [0, 0, 0],
    });

  it("asks for a box first", () => {
    expect(run(question, chartSituation())).toHaveProperty("problem");
  });

  it("is right when it holds most of the group and little else", () => {
    // The chart holds 18 such planets: 70% is 12.6, so 13 are enough.
    expect(verdict(run(question, chartSituation({ selected: box(13, 8) })))).toBe("correct");
    expect(verdict(run(question, chartSituation({ selected: box(12, 0) })))).toBe("incorrect");
    // 13 of 22 is under 60%.
    expect(verdict(run(question, chartSituation({ selected: box(13, 9) })))).toBe("incorrect");
  });

  it("names the kind of mistake it was, and keeps the box to draw", () => {
    const planets = "rocky planets in the optimistic zone";
    const boxed = (rocky: number, others: number) =>
      group(run(question, chartSituation({ selected: box(rocky, others) })));
    expect(boxed(18, 0)).toBe(`Boxed the ${planets}`);
    expect(boxed(18, 200)).toBe(`Boxed the ${planets} and too much else`);
    expect(boxed(9, 4)).toBe(`Boxed only some of the ${planets}`);
    expect(boxed(1, 40)).toBe(`Boxed somewhere else: hardly any ${planets}`);
    expect(boxed(0, 0)).toBe("Boxed an empty part of the chart");
    const drawn = { x0: -0.5, x1: 0.3, y0: 2600, y1: 7200 };
    expect(run(question, chartSituation({ selected: box(18, 0), box: drawn }))).toMatchObject({
      data: { box: drawn },
    });
  });
});

describe("a pick by rules", () => {
  const question = pickByRules(
    [
      RULES.inZone("conservative"),
      RULES.measuredRadiusAtMost(),
      RULES.starInModel,
      RULES.exoplanet,
    ],
    "Pick the best candidate.",
  );

  it("is right when every rule is met", () => {
    const twin = picked({ starlight: 0.8, temperature: 4000, radius: 1.1 });
    expect(verdict(run(question, chartSituation({ picks: [twin] })))).toBe("correct");
    expect(group(run(question, chartSituation({ picks: [twin] })))).toBe(
      "Picked one that fits every rule",
    );
  });

  it("names each rule a pick breaks", () => {
    const calculated = picked({
      starlight: 0.8,
      temperature: 4000,
      radius: 1.1,
      radiusCalculated: true,
    });
    const result = run(question, chartSituation({ picks: [calculated] }));
    expect(verdict(result)).toBe("incorrect");
    expect("feedback" in result && result.feedback).toContain("a measured radius");
    expect(group(result)).toMatch(/^Picked one without a measured radius/);
    const earth = markedIn(SOLAR_SYSTEM, "Earth");
    const solar = run(question, chartSituation({ picks: [earth] }));
    expect("feedback" in solar && solar.feedback).toContain("a planet of another star");
    // TRAPPIST-1's star is cooler than the model reaches.
    const e = markedIn(TRAPPIST_1, "TRAPPIST-1 e");
    expect(RULES.starInModel.test(e)).toBe(false);
  });

  it("compares starlight and temperature with Earth's and the Sun's", () => {
    const rule = RULES.starlightLikeEarth(1.25);
    expect(rule.label).toBe("starlight from 0.8 to 1.25 times Earth's");
    expect(rule.test(picked({ starlight: 0.81, temperature: 4000 }))).toBe(true);
    expect(rule.test(picked({ starlight: 0.79, temperature: 4000 }))).toBe(false);
    expect(rule.test(picked({ starlight: 1.25, temperature: 4000 }))).toBe(true);
    expect(RULES.starCoolerBy(1500).test(picked({ starlight: 1, temperature: 4272 }))).toBe(true);
    expect(RULES.starCoolerBy(1500).test(picked({ starlight: 1, temperature: 4300 }))).toBe(false);
  });
});
