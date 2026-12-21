import { describe, expect, it } from "vite-plus/test";
import {
  fitView,
  inView,
  logTicks,
  nearestPoint,
  panBy,
  tickLabel,
  toData,
  toScreen,
  viewOf,
  zoomAbout,
  type Rect,
} from "./plot";

const RECT: Rect = { left: 50, top: 20, width: 400, height: 300 };
const VIEW = viewOf([0.1, 1000], [0.5, 50]);

describe("a log–log view", () => {
  it("puts its corners at the rectangle's, and reads a point back", () => {
    expect(toScreen(VIEW, RECT, 0.1, 0.5)).toEqual([50, 320]);
    const [x, y] = toScreen(VIEW, RECT, 1000, 50);
    expect(x).toBeCloseTo(450, 9);
    expect(y).toBeCloseTo(20, 9);
    const [mass, radius] = toData(VIEW, RECT, ...toScreen(VIEW, RECT, 7.99, 1.875));
    expect(mass).toBeCloseTo(7.99, 9);
    expect(radius).toBeCloseTo(1.875, 9);
    expect(inView(VIEW, 1, 1)).toBe(true);
    expect(inView(VIEW, 2000, 1)).toBe(false);
  });

  it("pans by a share of itself, and zooms about a point that stays put", () => {
    const moved = panBy(VIEW, 0.25, 0);
    expect(moved.x0).toBeCloseTo(VIEW.x0 - 1, 9);
    const before = toData(VIEW, RECT, 150, 120);
    const zoomed = zoomAbout(VIEW, 0.25, 1 / 3, 2, { x: [0.1, 10], y: [0.1, 10] });
    const after = toData(zoomed, RECT, 150, 120);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
    expect(zoomed.x1 - zoomed.x0).toBeCloseTo((VIEW.x1 - VIEW.x0) / 2, 9);
    // Never past its spans.
    const far = zoomAbout(VIEW, 0.5, 0.5, 1e-6, { x: [0.1, 10], y: [0.1, 3] });
    expect(far.y1 - far.y0).toBe(3);
  });

  it("fits points with a margin, and at least the room asked", () => {
    const fit = fitView([
      [1, 1],
      [10, 2],
    ])!;
    expect(fit.x0).toBeCloseTo(-0.15, 9);
    expect(fit.x1).toBeCloseTo(1.15, 9);
    expect(fit.y1 - fit.y0).toBeCloseTo(Math.log10(2) + 0.3, 9);
    // Points closer than that are given the room.
    const close = fitView([
      [1, 1],
      [1.1, 1.1],
    ])!;
    expect(close.y1 - close.y0).toBeCloseTo(0.6, 9);
    expect(close.x1 - close.x0).toBeCloseTo(1, 9);
    expect(fitView([])).toBeNull();
  });

  it("marks powers of ten, and 2 and 5 where each decade has room", () => {
    expect(logTicks(0, 2, 100).map((t) => t.value)).toEqual([1, 10, 100]);
    expect(logTicks(0, 1, 300).map((t) => t.value)).toEqual([1, 2, 5, 10]);
    expect(logTicks(0, 1, 600).map((t) => t.value)).toEqual([1, 1.5, 2, 3, 4, 5, 7, 10]);
    expect(
      logTicks(-2, 4, 100)
        .filter((t) => t.major)
        .map((t) => t.value),
    ).toEqual([0.01, 1, 100, 10000]);
    expect(tickLabel(10000)).toBe("10,000");
    expect(tickLabel(0.01)).toBe("0.01");
  });

  it("finds the nearest point within reach", () => {
    const xs = [1, 10, 100];
    const ys = [1, 1, 1];
    const [sx, sy] = toScreen(VIEW, RECT, 10, 1);
    expect(nearestPoint(xs, ys, VIEW, RECT, sx + 3, sy, 10)).toBe(1);
    expect(nearestPoint(xs, ys, VIEW, RECT, sx + 30, sy, 10)).toBe(-1);
    expect(nearestPoint(xs, ys, VIEW, RECT, sx, sy, 10, (i) => i === 1)).toBe(-1);
  });
});
