import { describe, expect, it } from "vite-plus/test";
import { EXAMPLE_ANSWER } from "#/components/home/example-answer";
import { foldableIds, jsonRows, openAtFirst, pathId, previewOf } from "./json-rows";
import { JSON_COLORS } from "./JsonTree";
import { tokensOf } from "./shiki";

/** The rows as text, each at its indent. */
function textOf(value: unknown, open: ReadonlySet<string>) {
  return jsonRows(value, (id) => open.has(id)).map((row) => {
    const [start, end] = Array.isArray(row.value) ? "[]" : "{}";
    const text = {
      value: JSON.stringify(row.value),
      open: start,
      folded: `${start}…${end}`,
      close: end,
    }[row.kind];
    const name = row.name !== null && row.kind !== "close" ? `${JSON.stringify(row.name)}: ` : "";
    return "  ".repeat(row.depth) + name + text + (row.comma ? "," : "");
  });
}

const ODD = {
  data: { 'a "key"': "x\ny", empty: [], none: {}, list: [1, [true, null], { deep: -1e-13 }] },
  metadata: { "a/b": { c: 1 }, a: { "b/c": 2 } },
};

describe("jsonRows", () => {
  it("writes the lines JSON.stringify writes, with everything open", () => {
    for (const value of [ODD, EXAMPLE_ANSWER, [], {}, null, "text", 3]) {
      const lines = JSON.stringify(value, null, 2).split("\n");
      expect(textOf(value, new Set(foldableIds(value)))).toEqual(lines);
    }
  });

  it("writes a folded value on one line, and each row has an id of its own", () => {
    const open = new Set([pathId([]), pathId(["data"])]);
    expect(textOf(ODD, open)).toEqual([
      "{",
      '  "data": {',
      '    "a \\"key\\"": "x\\ny",',
      '    "empty": [],',
      '    "none": {},',
      '    "list": […]',
      "  },",
      '  "metadata": {…}',
      "}",
    ]);
    const all = new Set(foldableIds(ODD));
    const ids = jsonRows(ODD, (id) => all.has(id)).map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("previewOf", () => {
  it("shows an object's first plain values, and says when there's more", () => {
    const measurement = EXAMPLE_ANSWER.data.measurements[0]!;
    expect(previewOf(measurement)).toEqual({
      shown: [
        ["quantity", "parallax"],
        ["value", 768.0665],
        ["unit", "mas"],
      ],
      more: true,
    });
    expect(previewOf({ a: 1 })).toEqual({ shown: [["a", 1]], more: false });
    expect(previewOf({ a: { b: 1 } })).toEqual({ shown: [], more: true });
  });
});

describe("openAtFirst", () => {
  it("opens a short answer whole", () => {
    expect(openAtFirst(ODD)).toEqual(new Set(foldableIds(ODD)));
  });

  it("opens a long one on its short lists and the ones named, each item folded", () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ i, more: [i] }));
    const long = { data: { identifiers: items(50), measurements: items(50), relations: items(2) } };
    expect(openAtFirst(long, ["measurements"])).toEqual(
      new Set([[], ["data"], ["data", "measurements"], ["data", "relations"]].map(pathId)),
    );
  });
});

describe("JSON_COLORS", () => {
  it("are the ones the docs color JSON in", () => {
    const line = tokensOf('{ "key": ["text", 1.5, true, null] }', "json")[0]!;
    const colorOf = (text: string) =>
      line.find((token) => token.content.includes(text))?.color?.toUpperCase();
    expect(colorOf("key")).toBe(JSON_COLORS.key);
    expect(colorOf("text")).toBe(JSON_COLORS.string);
    expect(colorOf("1.5")).toBe(JSON_COLORS.number);
    expect(colorOf("true")).toBe(JSON_COLORS.constant);
    expect(colorOf("null")).toBe(JSON_COLORS.constant);
  });
});
