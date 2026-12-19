import { describe, expect, test } from "vite-plus/test";
import type { CountedAnswer } from "api/rpc";
import {
  actualOf,
  edgeText,
  histogram,
  medianOf,
  numbersOf,
  optionRows,
  placeIn,
  rowsOf,
} from "./tally";

const given = (
  answer: string,
  verdict: CountedAnswer["verdict"],
  count: number,
  data: CountedAnswer["data"] = null,
): CountedAnswer => ({ answer, verdict, data, count });

describe("a choice", () => {
  const question = { options: ["Upper left", "Upper right", "Lower left"], answer: 0 };

  test("lists every option in its own order, chosen or not", () => {
    const rows = optionRows(question, [
      given("Upper right", "incorrect", 4),
      given("Upper left", "correct", 23),
    ]);
    expect(rows.map(({ label, count, right }) => [label, count, right])).toEqual([
      ["Upper left", 23, true],
      ["Upper right", 4, false],
      ["Lower left", 0, false],
    ]);
  });

  test("keeps an answer that is no longer an option", () => {
    const rows = optionRows(question, [given("In the middle", "incorrect", 2)]);
    expect(rows.at(-1)).toMatchObject({ label: "In the middle", count: 2, right: false });
  });
});

describe("rows", () => {
  test("count a task's answers by kind, the right ones first, each with its examples", () => {
    const giants = { group: "Picked a star among the giants" };
    const rows = rowsOf([
      given("Arcturus", "incorrect", 3, giants),
      given("Pollux", "incorrect", 5, giants),
      given("Sirius B", "correct", 2, { group: "Picked a star among the white dwarfs" }),
    ]);
    expect(rows.map((r) => [r.label, r.count])).toEqual([
      ["Picked a star among the white dwarfs", 2],
      ["Picked a star among the giants", 8],
    ]);
    expect(rows[1].examples).toEqual([
      { answer: "Pollux", count: 5 },
      { answer: "Arcturus", count: 3 },
    ]);
  });

  test("keep a kind's boxes, and leave out words the kind already says", () => {
    const box = { x0: 0, x1: 1, y0: 10, y1: 15 };
    const [boxed, marked] = rowsOf([
      given("A box holding 20 stars", "correct", 1, { group: "Boxed the white dwarfs", box }),
      given("Earth and Mars", "incorrect", 1, { group: "Marked Earth and Mars" }),
    ]);
    expect(boxed).toMatchObject({ boxes: [{ box, count: 1 }], examples: [] });
    expect(marked.examples).toEqual([]);
  });

  test("put a number's right answers in one row", () => {
    const rows = rowsOf(
      [
        given("112 times", "correct", 4),
        given("113 times", "correct", 6),
        given("0.0089 times", "incorrect", 5),
      ],
      "Within 10% of it",
    );
    expect(rows.map((r) => [r.label, r.count])).toEqual([
      ["Within 10% of it", 10],
      ["0.0089 times", 5],
    ]);
    expect(rows[0].examples.map((e) => e.answer)).toEqual(["113 times", "112 times"]);
  });
});

describe("numbers", () => {
  test("their middle counts each as often as it was typed", () => {
    expect(medianOf([])).toBeNull();
    expect(
      medianOf([
        { value: 50, count: 3 },
        { value: 10, count: 1 },
      ]),
    ).toBe(50);
    expect(
      medianOf([
        { value: 10, count: 1 },
        { value: 20, count: 1 },
      ]),
    ).toBe(15);
  });

  test("are read from an answer's data, and the data's own beside them", () => {
    const answers = [
      given("50 %", "revealed", 2, { value: 50, actual: 94.2 }),
      given("as typed", "revealed", 1),
    ];
    expect(numbersOf(answers)).toEqual([{ value: 50, count: 2 }]);
    expect(actualOf(answers)).toBe(94.2);
    expect(actualOf([given("x", "recorded", 1)])).toBeNull();
  });
});

describe("a histogram", () => {
  const of = (values: number[], unit = "stars", actual: number | null = null) =>
    histogram(
      values.map((value) => ({ value, count: 1 })),
      { unit, actual },
    )!;

  test("shows percentages from 0 to 100, in tens, and 100 in the last", () => {
    const { edges, counts } = of([0, 45, 50, 100], "%", 94.2);
    expect(edges).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(counts).toEqual([1, 0, 0, 0, 1, 1, 0, 0, 0, 1]);
  });

  test("gives other numbers round edges that take them all in, and the data's", () => {
    const { edges, log } = of([8, 12, 25], "stars", 31);
    expect(log).toBe(false);
    expect(edges[0]).toBeLessThanOrEqual(8);
    expect(edges.at(-1)).toBeGreaterThanOrEqual(31);
  });

  test("counts in multiples where they span many sizes", () => {
    const { edges, counts, log } = of([2, 100, 300, 500], "in 1,000", 4.8);
    expect(log).toBe(true);
    expect(edges).toEqual([2, 5, 10, 20, 50, 100, 200, 500]);
    expect(counts).toEqual([1, 0, 0, 0, 0, 1, 2]);
  });

  test("keeps every number and few bars, whatever was typed", () => {
    for (const values of [[0], [7], [-3, 4], [0, 1e9], [1e-6, 1e15], [0.5, 0.5], [3e-7, 4e-7]]) {
      const { edges, counts } = of(values);
      expect(counts.reduce((a, b) => a + b)).toBe(values.length);
      expect(counts.length).toBeLessThanOrEqual(13);
      expect(edges).toEqual([...edges].sort((a, b) => a - b));
      expect(new Set(edges).size).toBe(edges.length);
    }
  });

  test("places a number by its bar, and its share of it", () => {
    const tens = of([0, 100], "%");
    expect(placeIn(tens, 94.2)).toBeCloseTo(0.942);
    expect(placeIn(tens, 100)).toBe(1);
    const wide = of([1, 1000]);
    expect(placeIn(wide, wide.edges[0])).toBe(0);
    expect(placeIn(wide, 1000)).toBe(1);
    expect(placeIn(wide, 10)).toBeCloseTo(1 / 3);
  });

  test("writes its edges short", () => {
    expect([0.5, 200, 2000, 10_000, 4e13].map(edgeText)).toEqual([
      "0.5",
      "200",
      "2,000",
      "10K",
      "40T",
    ]);
  });
});
