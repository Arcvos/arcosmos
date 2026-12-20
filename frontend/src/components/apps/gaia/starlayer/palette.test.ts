import { describe, expect, it } from "vite-plus/test";
import { starColor } from "#/components/apps/nearby/stars";
import { glowColor } from "./palette";

describe("glowColor", () => {
  it("is blue for A stars, white for F, yellow for G, orange for K and redder for M", () => {
    const [ar, , ab] = glowColor(starColor(0)); // A0
    expect(ab - ar).toBeGreaterThan(100);
    const f = glowColor(starColor(0.38)); // F0
    expect(Math.min(...f)).toBeGreaterThan(180);
    const [gr, gg, gb] = glowColor(starColor(0.82)); // the Sun
    expect(gr).toBe(255);
    expect(gg - gb).toBeGreaterThan(80);
    const [, kg] = glowColor(starColor(1.43)); // K5
    expect(kg).toBeLessThan(gg);
    const [, mg] = glowColor(starColor(3.2)); // M5
    expect(mg).toBeLessThan(kg);
  });

  it("is more vivid than the star's own color", () => {
    const sun = starColor(0.82);
    const spread = (c: number[]) => Math.max(...c) - Math.min(...c);
    expect(spread(glowColor(sun))).toBeGreaterThan(2 * spread(sun));
  });

  it("follows the blackbody curve without a jump", () => {
    let last = glowColor(starColor(-0.3));
    for (let bpRp = -0.3; bpRp <= 4; bpRp += 0.02) {
      const glow = glowColor(starColor(bpRp));
      for (let k = 0; k < 3; k++) expect(Math.abs(glow[k] - last[k])).toBeLessThan(20);
      last = glow;
    }
  });
});
