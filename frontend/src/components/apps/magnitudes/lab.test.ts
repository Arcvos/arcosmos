import { describe, expect, it } from "vite-plus/test";
import { placeLabels, placesOf, rangeOf, spanOf, uOfLy } from "./chart";
import { BRIGHT_ROWS, NEAR_ROWS } from "./fixture";
import {
  brightestFarther,
  brightestThatNear,
  inSet,
  listOf,
  looksTimesBrighter,
  marksOf,
  mostLight,
  mostLightTied,
  nearestReachLy,
  outshineSun,
  parseLabSearch,
  pickMostLight,
  seenByEye,
  starNamed,
  timesFainterFromTen,
  timesTheSun,
  withoutG,
} from "./lab";
import { LIST_SIZE, starsOf, timesBrighter } from "./model";
import { derivedText, publishedText } from "./text";
import { shownSituation } from "./testSituation";

const SHOWN = shownSituation();
const names = (stars: { name: string }[]) => stars.map((s) => s.name);

describe("the magnitudes instrument's stars", () => {
  it("are the two lists, the Sun left out, a star in both drawn once", () => {
    const { stars, brightest, nearest, unplaced } = starsOf(BRIGHT_ROWS, NEAR_ROWS);
    expect(brightest).toHaveLength(LIST_SIZE);
    expect(nearest).toHaveLength(LIST_SIZE);
    expect(unplaced).toEqual([]);
    expect(names(stars)).not.toContain("Sun");
    // Sirius, Rigel Kentaurus and Procyon are rows of the nearby table: one star each.
    expect(stars).toHaveLength(2 * LIST_SIZE - 3);
    const sirius = starNamed(SHOWN, "Sirius");
    expect(sirius).toMatchObject({ key: "cns5:1676", brightRank: 1, nearRank: 8, gSource: "cns5" });
    // Its G and its absolute G come from the same row, so they agree with its distance.
    expect(sirius.g!.value).toBe(-1.063531480944323);
    expect(sirius.hp!.value).toBe(-1.0876);
  });

  it("draw a star once even where its link to its nearby row is missing", () => {
    const unlinked = BRIGHT_ROWS.map((row) => ({ ...row, nearby_star: null }));
    const { stars } = starsOf(unlinked, NEAR_ROWS);
    expect(stars).toHaveLength(2 * LIST_SIZE - 3);
    expect(stars.filter((s) => s.name === "Sirius")).toHaveLength(1);
  });

  it("say where each G comes from", () => {
    expect(starNamed(SHOWN, "Proxima Centauri").gSource).toBe("gaia");
    expect(starNamed(SHOWN, "Rigel").gSource).toBe("estimate");
    expect(starNamed(SHOWN, "Procyon").gSource).toBe("cns5");
    expect(names(withoutG(SHOWN, "nearest"))).toEqual(["Luhman 16", "WISE 0855-0714", "EZ Aqr"]);
  });

  it("print values as published, and derived ones rounded to their uncertainty", () => {
    const proxima = starNamed(SHOWN, "Proxima Centauri");
    expect(publishedText(proxima.g!)).toBe("8.984749 ± 0.00071");
    expect(derivedText(proxima.ly)).toBe("4.24646 ± 0.00031");
    const sirius = starNamed(SHOWN, "Sirius");
    // CNS5 gives Sirius's G to 16 digits, which no one reads at a glance: rounded to its error.
    expect(sirius.g!.value).toBe(-1.063531480944323);
    expect(publishedText(sirius.g!)).toBe("−1.064 ± 0.082");
    expect(derivedText(sirius.absG!)).toBe("1.831 ± 0.082");
  });
});

describe("the magnitudes instrument's state", () => {
  it("is read from a step's address, the brightest as they look by default", () => {
    expect(parseLabSearch({})).toEqual({ show: "sky", set: "brightest" });
    expect(
      parseLabSearch({
        show: "distance",
        set: "both",
        after: "ten",
        mark: "Sirius",
        pick: "hip:1",
      }),
    ).toEqual({ show: "distance", set: "both", after: "ten", mark: "Sirius", pick: "hip:1" });
    expect(parseLabSearch({ show: "sizes", set: 3, adds: "all" })).toEqual({
      show: "sky",
      set: "brightest",
    });
    expect(marksOf({ mark: "Sirius|Proxima Centauri" })).toEqual(["Sirius", "Proxima Centauri"]);
  });

  it("draws a set's stars", () => {
    const sirius = starNamed(SHOWN, "Sirius");
    const rigel = starNamed(SHOWN, "Rigel");
    expect([inSet(sirius, "brightest"), inSet(sirius, "nearest")]).toEqual([true, true]);
    expect([inSet(rigel, "brightest"), inSet(rigel, "nearest"), inSet(rigel, "both")]).toEqual([
      true,
      false,
      true,
    ]);
  });
});

describe("what the magnitudes instrument works out", () => {
  it("counts the nearest stars seen by eye", () => {
    expect(SHOWN.eye).toBe(6);
    expect(names(seenByEye(SHOWN, "nearest"))).toEqual([
      "Rigel Kentaurus",
      "Sirius",
      "Ran",
      "61 Cyg B",
      "61 Cyg A",
      "Procyon",
    ]);
    expect(seenByEye(SHOWN, "brightest")).toHaveLength(LIST_SIZE);
  });

  it("works out brightness ratios from magnitudes", () => {
    expect(timesBrighter(-5, 0)).toBeCloseTo(100, 10);
    expect(timesBrighter(0, 1)).toBeCloseTo(2.512, 3);
    expect(looksTimesBrighter(SHOWN, "Sirius", "Proxima Centauri")).toBeCloseTo(10455, 0);
  });

  it("finds how few of the brightest are as near as the nearest", () => {
    expect(nearestReachLy(SHOWN)).toBeCloseTo(11.46, 2);
    expect(names(brightestThatNear(SHOWN))).toEqual([
      "Sirius",
      "Rigel Kentaurus",
      "Procyon",
      "Toliman",
    ]);
    const farther = brightestFarther(SHOWN);
    expect(farther).toHaveLength(16);
    expect(farther[0].name).toBe("Altair");
    expect(farther.at(-1)!.name).toBe("Rigel");
    expect(farther.filter((s) => s.ly.value > 100)).toHaveLength(9);
  });

  it("moves a star to 10 parsecs by the inverse square law", () => {
    const sirius = starNamed(SHOWN, "Sirius");
    expect(SHOWN.standardLy).toBeCloseTo(32.616, 3);
    expect(timesFainterFromTen(SHOWN, "Sirius")).toBeCloseTo((10 / sirius.pc.value) ** 2, 10);
    // As the API's absolute G has it.
    expect(timesFainterFromTen(SHOWN, "Sirius")).toBeCloseTo(
      timesBrighter(sirius.g!.value, sirius.absG!.value),
      6,
    );
  });

  it("finds the stars that give off the most light, as far as their errors tell", () => {
    expect(mostLight(SHOWN).name).toBe("Rigel");
    expect(names(mostLightTied(SHOWN))).toEqual(["Rigel", "Betelgeuse", "Antares"]);
    expect(timesTheSun(SHOWN, mostLight(SHOWN))).toBeCloseTo(43130, -1);
    expect(names(outshineSun(SHOWN, "nearest"))).toEqual(["Rigel Kentaurus", "Sirius", "Procyon"]);
    expect(listOf(SHOWN, "nearest")[0].name).toBe("Proxima Centauri");
  });

  it("checks a star picked as the most luminous", () => {
    const task = pickMostLight("Which?", (_, star) => `Not ${star.name}.`);
    expect(task.check(SHOWN)).toEqual({ problem: expect.stringContaining("Pick a star first") });
    expect(task.check(shownSituation("Luhman 16"))).toEqual({
      problem: expect.stringContaining("no absolute magnitude"),
    });
    expect(task.check(shownSituation("Antares"))).toMatchObject({
      verdict: "correct",
      data: { group: "Picked one of the most luminous" },
    });
    expect(task.check(shownSituation("Sirius"))).toMatchObject({
      verdict: "incorrect",
      feedback: "Not Sirius.",
      data: { group: "Picked a star that looks bright" },
    });
    expect(task.check(shownSituation("Wolf 359"))).toMatchObject({
      data: { group: "Picked one of the nearest" },
    });
    expect(task.check(shownSituation("Spica"))).toMatchObject({
      data: { group: "Picked another star" },
    });
  });
});

describe("the magnitudes chart", () => {
  const span = spanOf(SHOWN.stars, SHOWN.standardLy);

  it("stands the stars in a row by how bright they look, those with no G last", () => {
    const places = placesOf(SHOWN.stars, "sky", "both", span);
    const shown = [...SHOWN.stars].sort((a, b) => places.get(a.key)!.u - places.get(b.key)!.u);
    expect(shown[0].name).toBe("Sirius");
    expect(names(shown.slice(-3)).sort()).toEqual(["EZ Aqr", "Luhman 16", "WISE 0855-0714"]);
    expect([...places.values()].every((p) => p.u > 0 && p.u < 1 && p.alpha === 1)).toBe(true);
  });

  it("keeps the stars not shown at their own place, unseen", () => {
    const places = placesOf(SHOWN.stars, "sky", "brightest", span);
    const proxima = places.get(starNamed(SHOWN, "Proxima Centauri").key)!;
    expect(proxima.alpha).toBe(0);
    const both = placesOf(SHOWN.stars, "sky", "both", span);
    expect(proxima.u).toBe(both.get(starNamed(SHOWN, "Proxima Centauri").key)!.u);
  });

  it("puts every star at its distance, 10 parsecs included", () => {
    for (const star of SHOWN.stars) {
      const u = uOfLy(star.ly.value, span);
      expect(u).toBeGreaterThan(0);
      expect(u).toBeLessThan(1);
    }
    const ten = placesOf(SHOWN.stars, "ten", "both", span);
    const far = placesOf(SHOWN.stars, "distance", "both", span);
    const rigel = starNamed(SHOWN, "Rigel").key;
    // Moved to 10 parsecs, a star keeps its distance across and changes its magnitude.
    expect(ten.get(rigel)!.u).toBe(far.get(rigel)!.u);
    expect(ten.get(rigel)!.mag).toBeCloseTo(-6.917, 3);
  });

  it("spans the magnitudes drawn, with the eye's limit or the Sun", () => {
    const sky = rangeOf(SHOWN.stars, "sky", "brightest", SHOWN);
    expect(sky.bright).toBeLessThan(-1.1);
    expect(sky.faint).toBeGreaterThan(6);
    const ten = rangeOf(SHOWN.stars, "ten", "both", SHOWN);
    expect(ten.bright).toBeLessThan(-6.9);
    expect(ten.faint).toBeGreaterThan(14.1);
  });

  it("places names clear of each other, a forced one wherever it must", () => {
    const bounds = { left: 0, top: 0, right: 400, bottom: 100 };
    const name = (key: string, x: number) => ({ key, x, y: 50, clear: 10, width: 60, height: 16 });
    const placed = placeLabels([name("a", 100), name("b", 110), name("c", 120)], bounds, []);
    expect([...placed.keys()]).toEqual(["a", "b", "c"]);
    const boxes = [...placed.values()];
    for (const [i, box] of boxes.entries()) {
      for (const other of boxes.slice(i + 1)) {
        const apart =
          box.right <= other.left ||
          other.right <= box.left ||
          box.bottom <= other.top ||
          other.bottom <= box.top;
        expect(apart).toBe(true);
      }
    }
    const crowded = [
      name("a", 100),
      name("b", 102),
      name("c", 104),
      name("d", 106),
      name("e", 108),
    ];
    expect(placeLabels(crowded, bounds, []).size).toBeLessThan(5);
    expect(placeLabels(crowded, bounds, [], new Set(["e"])).has("e")).toBe(true);
  });

  it("keeps a name off the other stars, or leaves it out", () => {
    const bounds = { left: 0, top: 0, right: 400, bottom: 100 };
    const name = { key: "a", x: 100, y: 50, clear: 10, width: 60, height: 16 };
    const right = { key: "b", x: 140, y: 50, r: 8 };
    const at = placeLabels([name], bounds, [], new Set(), [right]).get("a")!;
    expect(at.right <= 132 || at.top >= 58 || at.bottom <= 42).toBe(true);
    const around = [
      right,
      { key: "c", x: 60, y: 50, r: 8 },
      { key: "d", x: 100, y: 20, r: 12 },
      { key: "e", x: 100, y: 80, r: 12 },
      { key: "f", x: 130, y: 25, r: 12 },
      { key: "g", x: 130, y: 75, r: 12 },
      { key: "h", x: 70, y: 25, r: 12 },
      { key: "i", x: 70, y: 75, r: 12 },
    ];
    expect(placeLabels([name], bounds, [], new Set(), around).has("a")).toBe(false);
    expect(placeLabels([name], bounds, [], new Set(["a"]), around).has("a")).toBe(true);
  });
});
