import { describe, expect, it } from "vite-plus/test";
import { check, type Question } from "#/components/labs/engine";
import { float32Text, selectionCsv } from "./export";
import { countWithin, pickRegion, regionOf, selectRegion, tally, type Situation } from "./lab";
import { SUN } from "./scales";
import { situation, stars, WHITE_DWARF_BOX } from "./testStars";

type Q = Question<Situation>;

function answer(question: Q, s = situation()) {
  const result = check(question, null, s);
  if ("problem" in result) throw new Error(result.problem);
  return result;
}

const problem = (question: Q, s = situation()) => {
  const result = check(question, null, s);
  return "problem" in result ? result.problem : null;
};

describe("counting for a lab", () => {
  it("tells the groups apart, and counts a box's stars by group", () => {
    expect(regionOf(0.1, 12.5)).toBe("whiteDwarfs");
    expect(regionOf(1.3, 0.6)).toBe("giants");
    expect(regionOf(SUN.bpRp, SUN.absoluteG)).toBe("mainSequence");
    const p = stars();
    const mask = new Uint8Array(p.count).fill(1);
    expect(tally(p, mask, WHITE_DWARF_BOX)).toEqual({
      total: 3,
      whiteDwarfs: 3,
      giants: 0,
      mainSequence: 0,
    });
    // A hidden star isn't in any box.
    mask[6] = 0;
    expect(tally(p, mask, WHITE_DWARF_BOX).total).toBe(2);
  });

  it("counts the stars within a distance, whatever the filters", () => {
    const p = stars();
    expect(countWithin(p, 10)).toBe(6);
    expect(countWithin(p, 20)).toBe(10);
  });
});

describe("the diagram's tasks", () => {
  it("takes a box that holds most of a group and little else", () => {
    const question = selectRegion("whiteDwarfs", "?");
    const p = stars();
    const mask = new Uint8Array(p.count).fill(1);
    const boxed = (box: typeof WHITE_DWARF_BOX) => situation({ selected: tally(p, mask, box) });
    expect(problem(question)).toMatch(/Draw a box/);
    expect(answer(question, boxed(WHITE_DWARF_BOX)).verdict).toBe("correct");
    // One of the three white dwarfs: too few.
    const few = answer(question, boxed({ x0: -0.5, x1: 0.2, y0: 11, y1: 16 }));
    expect(few.verdict).toBe("incorrect");
    expect(few.feedback).toMatch(/wider/);
    // The whole diagram: every white dwarf, but seven other stars.
    const all = answer(question, boxed({ x0: -1, x1: 5, y0: -5, y1: 20 }));
    expect(all.verdict).toBe("incorrect");
    expect(all.feedback).toMatch(/tighter/);
    // An empty box.
    expect(answer(question, boxed({ x0: 4, x1: 5, y0: 0, y1: 1 })).verdict).toBe("incorrect");
  });

  it("names the kind of mistake a box was, for a class's results", () => {
    const question = selectRegion("whiteDwarfs", "?");
    const p = stars();
    const mask = new Uint8Array(p.count).fill(1);
    const data = (box: typeof WHITE_DWARF_BOX) =>
      answer(question, situation({ selected: tally(p, mask, box), box })).data;
    expect(data(WHITE_DWARF_BOX)).toEqual({
      group: "Boxed the white dwarfs",
      box: WHITE_DWARF_BOX,
    });
    const group = (x0: number, x1: number, y0: number, y1: number) =>
      data({ x0, x1, y0, y1 })?.group;
    expect(group(-0.5, 0.2, 11, 16)).toBe("Boxed only some of the white dwarfs");
    expect(group(-1, 5, -5, 20)).toBe("Boxed the white dwarfs and too much else");
    expect(group(4, 5, 0, 1)).toBe("Boxed an empty part of the diagram");
    expect(group(1.2, 1.4, 0, 1)).toBe("Boxed the giants instead");
    expect(group(-0.5, 1.6, 1, 8)).toBe("Boxed the main-sequence stars instead");
    expect(group(2.2, 3.5, 10, 14)).toBe("Boxed the red dwarfs instead");
  });

  it("takes a picked star of the group asked for", () => {
    const question = pickRegion("giants", "?");
    expect(problem(question)).toMatch(/Click a star/);
    const giant = situation({
      pick: { label: "Arcturus", bpRp: 1.4, absoluteG: -0.6, distancePc: 11.3 },
    });
    expect(answer(question, giant)).toMatchObject({
      answer: "Arcturus",
      verdict: "correct",
      data: { group: "Picked a star among the giants" },
    });
    const sun = situation({
      pick: { label: "The Sun", bpRp: SUN.bpRp, absoluteG: SUN.absoluteG, distancePc: null },
    });
    const wrong = answer(question, sun);
    expect(wrong.verdict).toBe("incorrect");
    expect(wrong.feedback).toContain("on the main sequence");
  });
});

describe("the selection as CSV", () => {
  it("writes a float32 with the digits it holds, no more", () => {
    expect(float32Text(Math.fround(0.82))).toBe("0.82");
    expect(float32Text(Math.fround(11.5))).toBe("11.5");
    expect(float32Text(Math.fround(8.984749))).toBe("8.984749");
    expect(float32Text(Math.fround(-0.1))).toBe("-0.1");
    expect(float32Text(0)).toBe("0");
    expect(float32Text(NaN)).toBe("");
  });

  it("lists the shown stars inside the box, with their keys in full", () => {
    const p = stars();
    const mask = new Uint8Array(p.count).fill(1);
    mask[7] = 0;
    const lines = selectionCsv(p, mask, WHITE_DWARF_BOX).split("\r\n");
    expect(lines[0]).toBe(
      "catalog,record,name,designation,bp_rp,absolute_g_mag,placed_from_hipparcos,distance_pc,parallax_over_error,planet_count",
    );
    expect(lines.slice(1)).toEqual([
      "gcns,5853498713190525006,,Gaia DR3 5853498713190525006,0.1,12.5,false,5,100,0",
      "gcns,5853498713190525008,,Gaia DR3 5853498713190525008,0.9,14.6,false,18,100,0",
      "",
    ]);
  });

  it("quotes a name with a comma, and keeps one from running as a formula", () => {
    const p = stars();
    const mask = new Uint8Array(p.count).fill(1);
    const lines = selectionCsv(p, mask, { x0: -0.5, x1: 1, y0: 0, y1: 6 }).split("\r\n");
    expect(lines[1]).toBe(
      'gcns,5853498713190525000,"Sirius, ""the Dog Star""",GJ 244 A,0,1.5,true,2,100,0',
    );
    expect(lines[2]).toContain(",'=SUM(A1),");
    // No parallax error in the stream: an empty cell.
    expect(selectionCsv(p, mask, { x0: 1.2, x1: 1.4, y0: 0, y1: 1 }).split("\r\n")[1]).toContain(
      ",20,,0",
    );
  });
});
