import { describe, expect, test } from "vite-plus/test";
import { boxLabel, boxLooks, placeLabels, typicalBox } from "./boxes";
import type { AnswerRow } from "./tally";

const row = (label: string, right = false, boxes: AnswerRow["boxes"] = []): AnswerRow => ({
  label,
  right,
  count: 1,
  examples: [],
  boxes,
});

describe("the boxes a class drew", () => {
  test("each kind has a line of its own", () => {
    const looks = boxLooks([row("right", true), row("a"), row("b"), row("c")]);
    expect(looks[0]).toEqual({ color: "var(--color-nebula-soft)", dash: "" });
    expect(new Set(looks.slice(1).map((l) => l.dash)).size).toBe(3);
  });

  test("a label leaves out what every one would say", () => {
    expect(boxLabel(row("Boxed the white dwarfs"))).toBe("White dwarfs");
    expect(boxLabel(row("Boxed only some of the giants"))).toBe("Only some of the giants");
    expect(boxLabel(row("Boxed somewhere else: hardly any rocky planets"))).toBe("Somewhere else");
  });

  test("the typical box counts each as often as it was drawn", () => {
    const box = (x0: number) => ({ x0, x1: x0 + 1, y0: 0, y1: 5 });
    expect(typicalBox([])).toBeNull();
    expect(
      typicalBox([
        { box: box(9), count: 1 },
        { box: box(2), count: 3 },
      ]),
    ).toEqual(box(2));
  });

  test("labels keep inside the plot and off one another", () => {
    const plot = { width: 400, height: 200 };
    const box = { x: 20, y: 50, width: 200, height: 100 };
    const [first, second, high] = placeLabels(
      [
        { box, width: 90 },
        { box, width: 90 },
        { box: { x: 300, y: 0, width: 80, height: 60 }, width: 70 },
      ],
      plot,
    );
    expect(first).toMatchObject({ x: 20, y: 24 });
    expect(second).toMatchObject({ x: 130, y: 24 });
    // No room over a box at the top: under it.
    expect(high!.y).toBeGreaterThanOrEqual(60);
    expect(placeLabels([{ box, width: 900 }], plot)).toEqual([null]);
    // Nor over what the drawing says there.
    const name = { x: 0, y: 20, width: 100, height: 20 };
    expect(placeLabels([{ box, width: 90 }], plot, [name])[0]).toMatchObject({ x: 130, y: 24 });
  });
});
