import { describe, expect, it } from "vite-plus/test";
import { ChartKeys, KEY_STEP, type ChartSpace } from "./chartKeys";
import { crowding } from "./density";

/** A chart of 0 to 10 across and down, drawn 400 px wide and high from (100, 50). */
function chart() {
  const rect = { left: 100, top: 50, width: 400, height: 400 };
  let [x0, y0, span] = [0, 0, 10];
  const space: ChartSpace = {
    rect,
    toScreen: (x, y) => [100 + ((x - x0) / span) * 400, 50 + ((y - y0) / span) * 400],
    toData: (sx, sy) => [x0 + ((sx - 100) / 400) * span, y0 + ((sy - 50) / 400) * span],
    pan: (fx, fy) => {
      x0 -= fx * span;
      y0 -= fy * span;
    },
    zoomAt: (sx, sy, factor) => {
      const [x, y] = space.toData(sx, sy);
      span /= factor;
      x0 = x - ((sx - 100) / 400) * span;
      y0 = y - ((sy - 50) / 400) * span;
    },
  };
  return space;
}
const STEP = (KEY_STEP / 400) * 10;

describe("the keys on a chart", () => {
  it("move a cursor from the middle, a fixed distance on screen", () => {
    const [keys, space] = [new ChartKeys(), chart()];
    keys.startCursor(space, null);
    expect(keys.cursor).toEqual([5, 5]);
    expect(keys.press(space, "ArrowRight", false)).toBe("moved");
    keys.press(space, "ArrowUp", false);
    expect(keys.cursor![0]).toBeCloseTo(5 + STEP);
    expect(keys.cursor![1]).toBeCloseTo(5 - STEP);
    keys.press(space, "+", false);
    const x = keys.cursor![0];
    keys.press(space, "ArrowRight", false);
    expect(keys.cursor![0] - x).toBeCloseTo(STEP / 1.6);
  });

  it("start on what is picked, where it's in view", () => {
    const [keys, space] = [new ChartKeys(), chart()];
    keys.startCursor(space, [2, 3]);
    expect(keys.cursor).toEqual([2, 3]);
    keys.startCursor(space, [20, 3]);
    expect(keys.cursor).toEqual([5, 5]);
  });

  it("move the chart under a cursor at its edge, so every place can be reached", () => {
    const [keys, space] = [new ChartKeys(), chart()];
    keys.startCursor(space, [10, 5]);
    for (let i = 0; i < 10; i++) keys.press(space, "ArrowRight", false);
    expect(keys.cursor![0]).toBeCloseTo(10 + 10 * STEP);
    expect(space.toScreen(...keys.cursor!)[0]).toBeLessThanOrEqual(500.001);
  });

  it("move a box, and size it with Shift, never to nothing", () => {
    const [keys, space] = [new ChartKeys(), chart()];
    keys.startBox(space, null);
    const [a, b] = keys.box!;
    keys.press(space, "ArrowLeft", false);
    expect(keys.box![0][0]).toBeCloseTo(a[0] - STEP);
    expect(keys.box![1][0]).toBeCloseTo(b[0] - STEP);
    keys.press(space, "ArrowDown", true);
    expect(keys.box![0][1]).toBeCloseTo(a[1]);
    expect(keys.box![1][1]).toBeCloseTo(b[1] + STEP);
    for (let i = 0; i < 50; i++) keys.press(space, "ArrowLeft", true);
    expect(keys.box![1][0]).toBeGreaterThan(keys.box![0][0]);
  });

  it("keep with Enter or Space, stop with Escape, and leave other keys to the page", () => {
    const [keys, space] = [new ChartKeys(), chart()];
    expect(keys.press(space, "ArrowLeft", false)).toBeNull();
    keys.startBox(space, null);
    expect(keys.press(space, "Enter", false)).toBe("kept");
    expect(keys.press(space, " ", false)).toBe("kept");
    expect(keys.press(space, "Escape", false)).toBe("cancelled");
    expect(keys.press(space, "Tab", false)).toBeNull();
  });
});

describe("a chart's crowding in words", () => {
  it("joins bins as crowded as each other and keeps the gaps between", () => {
    expect(crowding([0, 1, 2, 0, 0, 30, 400, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8], [5, 25, 100])).toBe(
      "a few from 1 to 3, none from 3 to 5, many from 5 to 6, very many from 6 to 7",
    );
    expect(crowding([0, 0], [0, 1, 2], [1, 2, 3])).toBe("");
  });

  it("never gives a count, which a step may be asking for", () => {
    const said = crowding([7919], ["low", "high"], [5, 25, 100]);
    expect(said).toBe("very many from low to high");
  });
});
