import { describe, expect, it } from "vite-plus/test";
import { check, type Checked } from "#/components/labs/engine";
import {
  blockedPercent,
  distanceKm,
  kmInWords,
  lightLeft,
  parseLabSearch,
  pickSeenBefore,
  radiusKm,
  situationOf,
  sunsApart,
  swallowedBy,
  timesLessDense,
  volumeRatio,
  widthRatio,
} from "./lab";
import { PROTOTYPE_SCENES, SCENE_IDS, sceneIndexOf } from "./prototype";
import { shownSituation } from "./testSituation";

const SHOWN = shownSituation();

describe("the scale instrument's scenes", () => {
  it("are named by their ids, in order", () => {
    expect(PROTOTYPE_SCENES.map((s) => s.id)).toEqual([...SCENE_IDS]);
    expect(sceneIndexOf("earth")).toBe(0);
    expect(PROTOTYPE_SCENES[sceneIndexOf("galaxy")].title).toBe("Our galaxy");
  });

  it("are read from a URL by id, the first where it names none", () => {
    expect(parseLabSearch({ scene: "galaxy", step: 5 })).toEqual({ scene: "galaxy" });
    expect(parseLabSearch({ scene: 3 })).toEqual({ scene: "earth" });
    expect(parseLabSearch({})).toEqual({ scene: "earth" });
  });
});

describe("what a question works out", () => {
  it("compares sizes", () => {
    expect(widthRatio(SHOWN, "Jupiter", "Earth")).toBeCloseTo(11.21, 2);
    // Flattened by its spin, Jupiter holds NASA's 1,321 Earths, not 11.21³, about 1,408.
    expect(volumeRatio(SHOWN, "Jupiter", "Earth")).toBeCloseTo(1321.3, 0);
    expect(SHOWN.bodies.Jupiter.flattening).toBeCloseTo(0.0649, 4);
    // Anything but a planet is a sphere of its radius.
    expect(volumeRatio(SHOWN, "Betelgeuse", "Sun")).toBeCloseTo(788 ** 3, -3);
    expect(blockedPercent(SHOWN, "Jupiter", "Sun")).toBeCloseTo(1.056, 2);
    expect(timesLessDense(SHOWN, "Betelgeuse", 18) / 1e6).toBeCloseTo(27.2, 1);
    expect(radiusKm(SHOWN, "Betelgeuse") / 1e6).toBeCloseTo(548.2, 1);
  });

  it("compares distances", () => {
    expect((distanceKm(SHOWN, "Proxima Centauri") ?? 0) / 1e12).toBeCloseTo(40.17, 1);
    expect((sunsApart(SHOWN, "Proxima Centauri") ?? 0) / 1e6).toBeCloseTo(28.87, 1);
    // The Sun itself has no distance to give.
    expect(distanceKm(SHOWN, "Sun")).toBeNull();
    expect(sunsApart(SHOWN, "Earth")).toBeNull();
    expect(swallowedBy(SHOWN, "Betelgeuse").map((o) => o.name)).toEqual([
      "Mercury",
      "Venus",
      "Earth",
      "Mars",
    ]);
    expect(kmInWords(4.0175e13)).toBe("40.2 trillion km");
    expect(kmInWords(1_391_400)).toBe("1.39 million km");
  });

  it("dates a star's light", () => {
    expect(lightLeft(SHOWN, 562)).toBe("around the year 1464");
    expect(lightLeft(SHOWN, 27_000)).toBe("about 27,000 years ago");
  });

  it("has no situation while a body is missing", () => {
    expect(situationOf({ sides: [], orbits: [], picked: null, year: 2026 })).toBeNull();
  });
});

describe("a star picked by when its light left it", () => {
  const question = pickSeenBefore(1609, "Pick one.");
  const pick = (lightYears: number | null) =>
    check(question, null, shownSituation({ picked: { name: "Rigel", lightYears } }));

  it("asks for a star, and one with a distance", () => {
    expect(check(question, null, SHOWN)).toEqual({
      problem: "Pick a star first: click one on the map, or choose one by name.",
    });
    expect(pick(null)).toMatchObject({ problem: expect.stringMatching(/no distance for Rigel/) });
  });

  it("is right for a star far enough away, and says when its light left", () => {
    const right = pick(863) as Checked;
    expect(right.verdict).toBe("correct");
    expect(right.data).toEqual({ group: "Picked a star far enough away" });
    expect(right.feedback).toBe(
      "Rigel is about 863 light-years away, so the light you see left it around the year 1163.",
    );
    const near = pick(8.6) as Checked;
    expect(near.verdict).toBe("incorrect");
    expect(near.data).toEqual({ group: "Picked a star too close" });
    expect(near.feedback).toMatch(/around the year 2017, after 1609\. Pick one farther away\./);
  });
});
