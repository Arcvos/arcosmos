import { describe, expect, it } from "vite-plus/test";
import type { Portrait } from "#/components/apps/portrait/portrait";
import type { SizeClass } from "#/components/apps/portrait/spectral";
import { heroInsets } from "./hero";

const star = (size: SizeClass) => ({ size, temperature: 4000, color: [1, 1, 1] }) as never;
const portrait = (...sizes: SizeClass[]): Portrait =>
  ({ kind: "stars", title: "", basis: [], stars: sizes.map(star) }) as never;

/** The height the portrait is drawn in, and where its middle is, from the insets. */
function framing(p: Portrait, width: number, height: number) {
  const { top, bottom, left, right } = heroInsets(p, width, height);
  expect(left).toBe(0);
  expect(right).toBe(0);
  return { drawnIn: height - top - bottom, middle: top + (height - top - bottom) / 2 };
}

describe("heroInsets", () => {
  it("draws a single star past its box, its middle near the foot", () => {
    const { drawnIn, middle } = framing(portrait("dwarf"), 384, 188);
    expect(drawnIn).toBeCloseTo(540);
    expect(middle).toBeGreaterThan(150);
    expect(middle).toBeLessThan(188);
  });

  it("draws a larger kind of star larger, by less than its radius is", () => {
    // Each kind's radius as a share of the height (portrait/renderer.ts, RADIUS).
    const radius = (size: SizeClass, share: number) =>
      framing(portrait(size), 384, 188).drawnIn * share;
    const dwarf = radius("dwarf", 0.2);
    const giant = radius("giant", 0.31);
    const supergiant = radius("supergiant", 0.41);
    expect(giant).toBeGreaterThan(dwarf);
    expect(supergiant).toBeGreaterThan(giant);
    expect(supergiant / dwarf).toBeLessThan(0.41 / 0.2);
  });

  it("draws it all smaller in a short window's shorter box", () => {
    const full = framing(portrait("dwarf"), 384, 188);
    const short = framing(portrait("dwarf"), 384, 94);
    expect(short.drawnIn).toBeCloseTo(full.drawnIn / 2);
    expect(short.middle).toBeCloseTo(full.middle / 2);
  });

  it("keeps a pair, and a thumbnail, whole and in view", () => {
    const pair = framing(portrait("dwarf", "dwarf"), 384, 188);
    expect(pair.middle).toBeLessThan(100);
    const thumbnail = framing(portrait("giant"), 96, 96);
    expect(thumbnail.middle).toBe(48);
    expect(thumbnail.drawnIn).toBeLessThan(200);
  });
});
