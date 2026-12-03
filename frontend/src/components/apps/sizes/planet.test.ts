import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import type { Measurement } from "api/rpc";
import { flatteningOf, GIANT_MIN, planetSpec, ROCKY_MAX, SOLAR_SYSTEM, worldOf } from "./planet";

const exoplanet = { canonical_name: "GJ 1214 b", sources: [], measurements: [] };

/** One of the Sun's planets as the API gives it: its radii from the Solar System compilation. */
function solar(name: string, equatorial: number, polar: number) {
  const source = { catalog: SOLAR_SYSTEM, release: "2026-12-02-0d56c8ab", record: name };
  const km = (quantity: string, value: number): Measurement => ({
    quantity,
    value,
    unit: "km",
    uncertainty: { kind: "symmetric", value: 4 },
    source,
  });
  return {
    canonical_name: name,
    sources: [{ ...source, match: { method: "catalog_record", confidence: 1 } }],
    measurements: [km("equatorial_radius", equatorial), km("polar_radius", polar)],
  };
}

describe("what a planet is drawn as", () => {
  it("goes by radius: rock, then a Neptune-like world, then a gas giant", () => {
    expect(worldOf(0.31)).toBe("rocky"); // Kepler-37 b
    expect(worldOf(1)).toBe("rocky");
    expect(worldOf(ROCKY_MAX)).toBe("neptune");
    expect(worldOf(2.73)).toBe("neptune"); // GJ 1214 b
    expect(worldOf(3.88)).toBe("neptune"); // Neptune
    expect(worldOf(GIANT_MIN)).toBe("giant");
    expect(worldOf(11.2)).toBe("giant"); // Jupiter
  });

  it("gives every world two colors, linear and within range", () => {
    for (const r of [1, 3, 12]) {
      const spec = planetSpec(exoplanet, r);
      expect(spec).toMatchObject({ flattening: 0, solar: false });
      for (const c of [...spec.color, ...spec.band]) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
      }
    }
  });

  it("draws the Sun's planets in their own colors, flattened as published", () => {
    // The IAU's one-bar radii (Archinal et al. 2018, Table 4).
    const saturn = solar("Saturn", 60268, 54364);
    expect(flatteningOf(saturn)).toBeCloseTo(1 - 54364 / 60268, 12);
    const spec = planetSpec(saturn, 9.45);
    expect(spec).toMatchObject({ world: "giant", solar: true });
    expect(spec.flattening).toBeCloseTo(0.098, 3);
    // Earth is blue, not the stand-in's gray rock its radius would give.
    const earth = planetSpec(solar("Earth", 6378.1366, 6356.7519), 1);
    expect(earth.world).toBe("neptune");
    expect(earth.color[2]).toBeGreaterThan(earth.color[0]);
    // A name alone doesn't make a planet the Sun's.
    expect(planetSpec({ ...exoplanet, canonical_name: "Earth" }, 1).solar).toBe(false);
  });

  it("wraps Mercury, Earth, Mars and Jupiter in NASA's maps, which are in public/planets", () => {
    const radii: Record<string, [number, number]> = {
      Mercury: [2440.53, 2438.26],
      Venus: [6051.8, 6051.8],
      Earth: [6378.1366, 6356.7519],
      Mars: [3396.19, 3376.2],
      Jupiter: [71492, 66854],
      Saturn: [60268, 54364],
      Uranus: [25559, 24973],
      Neptune: [24764, 24341],
    };
    const faces = Object.fromEntries(
      Object.entries(radii).map(([name, [a, c]]) => [name, planetSpec(solar(name, a, c), 1)]),
    );
    expect(Object.keys(faces).filter((n) => faces[n].map)).toEqual([
      "Mercury",
      "Earth",
      "Mars",
      "Jupiter",
    ]);
    for (const spec of Object.values(faces)) {
      if (!spec.map) continue;
      expect(spec.face).toBe("map");
      expect(existsSync(join(process.cwd(), "public", spec.map.url))).toBe(true);
      expect(spec.map.credit).toMatch(/NASA/);
    }
    expect(faces.Venus.face).toBe("featureless");
    expect(faces.Uranus.face).toBe("featureless");
    expect(faces.Saturn.face).toBe("stand-in");
    // Bare rock has no air to glow; Earth's is blue.
    expect(faces.Mercury.air).toBeNull();
    expect(faces.Earth.air![2]).toBeGreaterThan(faces.Earth.air![0]);
    expect(planetSpec(exoplanet, 1).air).toBeNull();
    expect(planetSpec(exoplanet, 12).air).not.toBeNull();
  });
});
