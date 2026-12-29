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
import {
  EYE_SPLIT_ARCMIN,
  foldCompanions,
  LIST_SIZE,
  NEAR_SPARE,
  starsOf,
  timesBrighter,
} from "./model";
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
    // Sirius, Rigil Kentaurus and Procyon are rows of the nearby table: one star each.
    expect(stars).toHaveLength(2 * LIST_SIZE - 3);
    const sirius = starNamed(SHOWN, "Sirius");
    expect(sirius).toMatchObject({ key: "cns5:1676", brightRank: 1, nearRank: 6, gSource: "v" });
    // Hipparcos saturated on it, so its G is the API's from V, not CNS5's from Hp: about 0.44
    // mag brighter. Its absolute G and distance come from the same row, so the three agree.
    const bright = BRIGHT_ROWS.find((row) => row.hip === 32349)!;
    expect(sirius.g!.value).toBe(bright.photometry.gaia_estimate!.g_mag.value);
    expect(sirius.absG!.value).toBe(bright.photometry.gaia_estimate!.absolute_g_mag!.value);
    expect(sirius.pc.value).toBe(bright.distance_from_sun!.value);
    expect(sirius.g!.value).toBeLessThan(-1.5);
    expect(sirius.hp!.value).toBe(-1.0876);
    // A star in both lists whose G is from Hp keeps its nearby row's values.
    const procyon = starNamed(SHOWN, "Procyon");
    expect(procyon).toMatchObject({ key: "cns5:1895", gSource: "cns5" });
    expect(procyon.g!.value).toBe(0.2605733290095062);
  });

  it("count α Centauri once, as the eye sees it, so the brightest are the textbooks' 20", () => {
    const { stars, brightest, folded } = starsOf(BRIGHT_ROWS, NEAR_ROWS);
    // Hipparcos measured Toliman (α Centauri B) apart, 19″ from Rigil Kentaurus (A).
    expect(folded.filter((f) => f.group === "brightest")).toEqual([
      {
        name: "Toliman",
        into: "Rigil Kentaurus",
        group: "brightest",
        arcsec: expect.closeTo(19.1, 1),
      },
    ]);
    expect(names(stars)).not.toContain("Toliman");
    // So the 20th brightest by Hp is Deneb, as in the V lists, and the spares go unused.
    const last = stars.find((s) => s.key === brightest.at(-1))!;
    expect(last.name).toBe("Deneb");
    expect(names(stars)).not.toContain("Regulus");
    // A star farther than the eye's limit from every brighter one counts on its own.
    expect(foldCompanions(BRIGHT_ROWS, "brightest").kept).toHaveLength(BRIGHT_ROWS.length - 1);
    expect(EYE_SPLIT_ARCMIN).toBe(1);
  });

  it("count the nearest the same way: a close pair once, and no brown dwarfs", () => {
    const { folded, brownDwarfs } = SHOWN;
    // RECONS's 19 nearest star systems, in CNS5's order, Proxima Centauri apart from α Centauri.
    expect(names(listOf(SHOWN, "nearest"))).toEqual([
      "Proxima Centauri",
      "Rigil Kentaurus",
      "Barnard's star",
      "Wolf 359",
      "Lalande 21185",
      "Sirius",
      "BL Cet",
      "Ross 154",
      "Ross 248",
      "Ran",
      "Lacaille 9352",
      "Ross 128",
      "EZ Aqr",
      "61 Cyg A",
      "Procyon",
      "Struve 2398 A",
      "Groombridge 34 A",
      "DX Cnc",
      "eps Ind A",
      "tau Cet",
    ]);
    const near = folded.filter((f) => f.group === "nearest");
    expect(near.map((f) => [f.name, f.into])).toEqual([
      ["61 Cyg B", "61 Cyg A"],
      ["Sirius B", "Sirius"],
      ["Struve 2398 B", "Struve 2398 A"],
      ["Groombridge 34 B", "Groombridge 34 A"],
      ["UV Cet", "BL Cet"],
    ]);
    // Sirius's position is for 1991 and Sirius B's for 2016, so no distance apart is given.
    expect(near.find((f) => f.name === "Sirius B")!.arcsec).toBeNull();
    expect(near[0].arcsec).toBeCloseTo(31.6, 0);
    // eps Ind B lies just past the 20th star. Luhman 16 is typed a multiple star.
    expect(brownDwarfs).toEqual(["Luhman 16", "WISE 0855-0714"]);
  });

  it("ask for enough rows to spare", () => {
    // The Sun's, the pairs' second stars and the brown dwarfs, and some for a new release.
    const used = NEAR_ROWS.findIndex((row) => row.object?.canonical_name === "tau Cet") + 1;
    expect(used).toBe(28);
    expect(LIST_SIZE + NEAR_SPARE).toBe(NEAR_ROWS.length);
    expect(NEAR_ROWS.length - used).toBeGreaterThanOrEqual(5);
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
    expect(starNamed(SHOWN, "Canopus").gSource).toBe("v");
    expect(names(withoutG(SHOWN, "nearest"))).toEqual(["EZ Aqr"]);
  });

  it("print values as published, and derived ones rounded to their uncertainty", () => {
    const proxima = starNamed(SHOWN, "Proxima Centauri");
    expect(publishedText(proxima.g!)).toBe("8.984749 ± 0.00071");
    expect(derivedText(proxima.ly)).toBe("4.24646 ± 0.00031");
    const procyon = starNamed(SHOWN, "Procyon");
    // CNS5 gives Procyon's G to 16 digits, which no one reads at a glance: rounded to its error.
    expect(procyon.g!.value).toBe(0.2605733290095062);
    expect(publishedText(procyon.g!)).toBe("0.261 ± 0.082");
    expect(derivedText(procyon.absG!)).toBe("2.531 ± 0.082");
    // Sirius's G is derived, from its V.
    const sirius = starNamed(SHOWN, "Sirius");
    expect(derivedText(sirius.g!)).toBe("−1.508 ± 0.048");
    expect(derivedText(sirius.absG!)).toBe("1.387 ± 0.049");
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
      "Rigil Kentaurus",
      "Sirius",
      "Ran",
      "61 Cyg A",
      "Procyon",
      "eps Ind A",
      "tau Cet",
    ]);
    expect(seenByEye(SHOWN, "brightest")).toHaveLength(LIST_SIZE);
  });

  it("works out brightness ratios from magnitudes", () => {
    expect(timesBrighter(-5, 0)).toBeCloseTo(100, 10);
    expect(timesBrighter(0, 1)).toBeCloseTo(2.512, 3);
    // 10.49 magnitudes apart, by Sirius's G from its V and Proxima's from Gaia.
    expect(looksTimesBrighter(SHOWN, "Sirius", "Proxima Centauri")).toBeCloseTo(15738, 0);
  });

  it("finds how few of the brightest are as near as the nearest", () => {
    expect(nearestReachLy(SHOWN)).toBeCloseTo(11.905, 2);
    expect(names(brightestThatNear(SHOWN))).toEqual(["Sirius", "Rigil Kentaurus", "Procyon"]);
    const farther = brightestFarther(SHOWN);
    expect(farther).toHaveLength(17);
    expect(farther[0].name).toBe("Altair");
    expect(farther.at(-1)!.name).toBe("Deneb");
    expect(farther.filter((s) => s.ly.value > 100)).toHaveLength(10);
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
    expect(mostLight(SHOWN).name).toBe("Deneb");
    expect(names(mostLightTied(SHOWN))).toEqual(["Deneb", "Rigel", "Betelgeuse", "Antares"]);
    expect(timesTheSun(SHOWN, mostLight(SHOWN))).toBeCloseTo(44310, -1);
    expect(names(outshineSun(SHOWN, "nearest"))).toEqual(["Rigil Kentaurus", "Sirius", "Procyon"]);
    expect(listOf(SHOWN, "nearest")[0].name).toBe("Proxima Centauri");
  });

  it("checks a star picked as the most luminous", () => {
    const task = pickMostLight("Which?", (_, star) => `Not ${star.name}.`);
    expect(task.check(SHOWN)).toEqual({ problem: expect.stringContaining("Pick a star first") });
    expect(task.check(shownSituation("EZ Aqr"))).toEqual({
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
    expect(shown.at(-1)!.name).toBe("EZ Aqr");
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
