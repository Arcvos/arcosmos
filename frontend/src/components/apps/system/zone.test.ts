import { KOPPARAPU_2014, habitableZoneFlux } from "@arcosmos/astronomy";
import type { Measurement } from "api/rpc";
import { describe, expect, it } from "vite-plus/test";
import { MAIN_SEQUENCE, mainSequenceStar, spectralTypeLabel } from "./main-sequence";
import { diagramPlanet, drawingReach, type DiagramPlanet } from "./orbits";
import { withZoneView, zoneViewOf } from "./search";
import type { Planet } from "./types";
import {
  edgesOf,
  hostStar,
  inZone,
  insolationDiffers,
  planetPlace,
  solarOverlay,
  whatIfStar,
  zoneOf,
} from "./zone";

const ARCHIVE = "nasa-exoplanet-archive";

/** A measurement as the API gives one, with only what the zone reads. */
function m(
  quantity: string,
  value: number,
  unit: string | null,
  catalog = ARCHIVE,
  extra: Partial<Measurement> = {},
): Measurement {
  return {
    quantity,
    value,
    unit,
    uncertainty: null,
    source: { catalog, release: "test", record: "test" },
    reference: null,
    ...extra,
  } as unknown as Measurement;
}

function planet(name: string, measurements: Measurement[]): Planet {
  return {
    id: name,
    canonical_name: name,
    object_type: "planet",
    measurements,
  } as unknown as Planet;
}

// TRAPPIST-1 as the archive's composite table gives it (local copy, 2026-12-13).
const TRAPPIST_1 = [
  m("log_luminosity", -3.25727, "log10(L_sun)"),
  m("effective_temperature", 2566, "K"),
];
const TRAPPIST_1_A: Record<string, number> = {
  b: 0.01154,
  c: 0.0158,
  d: 0.02227,
  e: 0.02925,
  f: 0.03849,
  g: 0.04683,
  h: 0.06189,
};

describe("the host's zone", () => {
  it("takes the archive's log luminosity and temperature first", () => {
    const star = hostStar([
      m("luminosity", 2, "L_sun", "literature"),
      ...TRAPPIST_1,
      m("effective_temperature", 2700, "K", "literature"),
    ]);
    expect(star?.kind).toBe("host");
    expect(star?.luminosity).toBeCloseTo(10 ** -3.25727, 12);
    expect(star?.temperature).toBe(2566);
  });

  it("reads the Sun's luminosity in watts from the Solar System compilation", () => {
    const star = hostStar([
      m("luminosity", 3.828e26, "W", "solar-system"),
      m("effective_temperature", 5772, "K", "solar-system"),
    ]);
    expect(star?.luminosity).toBeCloseTo(1, 12);
    const zone = zoneOf(star!);
    expect(zone.clamped).toBe(false);
    expect(zone.distance.runawayGreenhouse).toBeCloseTo(0.95, 2);
    expect(zone.distance.maximumGreenhouse).toBeCloseTo(1.68, 2);
  });

  it("draws none without both values, nor from a limit or a model estimate", () => {
    expect(hostStar([m("effective_temperature", 5000, "K")])).toBeNull();
    expect(hostStar([m("log_luminosity", 0, "log10(L_sun)")])).toBeNull();
    expect(
      hostStar([
        m("log_luminosity", 0, "log10(L_sun)", ARCHIVE, { limit: "upper" }),
        m("effective_temperature", 5000, "K"),
      ]),
    ).toBeNull();
    expect(
      hostStar([
        m("luminosity_estimated", 1, "L_sun", "gaia-dr4"),
        m("effective_temperature", 5000, "K"),
      ]),
    ).toBeNull();
  });

  it("clamps TRAPPIST-1's 2566 K to the model's 2600 K", () => {
    const zone = zoneOf(hostStar(TRAPPIST_1)!);
    expect(zone.clamped).toBe(true);
    expect(zone.temperature).toBe(KOPPARAPU_2014.temperatureRange[0]);
    const edges = edgesOf(zone);
    expect(edges).toEqual([...edges].sort((x, y) => x - y));
  });
});

describe("where planets sit", () => {
  it("puts TRAPPIST-1 e, f and g in the conservative zone, d in the optimistic one", () => {
    const star = hostStar(TRAPPIST_1)!;
    const places = Object.fromEntries(
      Object.entries(TRAPPIST_1_A).map(([k, a]) => [k, planetPlace(star, a, 0).place]),
    );
    expect(places).toEqual({
      b: "interior",
      c: "interior",
      d: "optimisticInner",
      e: "conservative",
      f: "conservative",
      g: "conservative",
      h: "exterior",
    });
  });

  it("places the Sun's planets as the model does: Earth and Mars in, Venus too close", () => {
    const sun = hostStar([m("luminosity", 1, "L_sun"), m("effective_temperature", 5772, "K")])!;
    expect(planetPlace(sun, 0.72333566, 0.00677672).place).toBe("interior");
    expect(planetPlace(sun, 1.00000261, 0.01671123).place).toBe("conservative");
    expect(planetPlace(sun, 1.52371034, 0.0933941).place).toBe("conservative");
    expect(planetPlace(sun, 5.202887, 0.04838624).place).toBe("exterior");
  });

  it("gives an eccentric orbit's closest and farthest starlight", () => {
    const sun = hostStar([m("luminosity", 1, "L_sun"), m("effective_temperature", 5772, "K")])!;
    const p = planetPlace(sun, 1, 0.5);
    expect(p.starlight).toBe(1);
    expect(p.swing?.closest.starlight).toBeCloseTo(4, 12);
    expect(p.swing?.farthest.starlight).toBeCloseTo(1 / 2.25, 12);
    expect(p.swing?.closest.place).toBe("interior");
    expect(planetPlace(sun, 1, 0).swing).toBeNull();
  });

  it("counts the optimistic zone as holding the conservative one", () => {
    expect(inZone("conservative", "optimistic")).toBe(true);
    expect(inZone("optimisticOuter", "conservative")).toBe(false);
    expect(inZone("exterior", "optimistic")).toBe(false);
  });

  it("shows the archive's insolation only when it strays more than 20% from L/a²", () => {
    expect(insolationDiffers(1.19, 1)).toBe(false);
    expect(insolationDiffers(1.21, 1)).toBe(true);
    expect(insolationDiffers(0.79, 1)).toBe(true);
  });
});

describe("another star in the host's place", () => {
  it("offers only main-sequence stars the model covers, hottest first", () => {
    const [low, high] = KOPPARAPU_2014.temperatureRange;
    expect(MAIN_SEQUENCE[0].type).toBe("F1V");
    expect(MAIN_SEQUENCE.at(-1)?.type).toBe("M7.5V");
    for (const row of MAIN_SEQUENCE) {
      expect(row.temperature).toBeGreaterThanOrEqual(low);
      expect(row.temperature).toBeLessThanOrEqual(high);
    }
    const temperatures = MAIN_SEQUENCE.map((r) => r.temperature);
    expect(temperatures).toEqual([...temperatures].sort((x, y) => y - x));
  });

  it("reads a type from the URL loosely, and writes it for prose", () => {
    expect(mainSequenceStar("k5v")?.type).toBe("K5V");
    expect(mainSequenceStar("K5 V")?.temperature).toBe(4440);
    expect(mainSequenceStar("M9V")).toBeNull();
    expect(mainSequenceStar(undefined)).toBeNull();
    expect(spectralTypeLabel("F9.5V")).toBe("F9.5 V");
  });

  it("moves the zone with the star while the planets keep their orbits", () => {
    const g2 = whatIfStar(mainSequenceStar("G2V")!);
    const m5 = whatIfStar(mainSequenceStar("M5V")!);
    expect(g2.luminosity).toBeCloseTo(10 ** 0.01, 12);
    expect(zoneOf(m5).distance.runawayGreenhouse).toBeLessThan(
      zoneOf(g2).distance.runawayGreenhouse / 5,
    );
    // Earth's orbit around an M5 V star gets far too little light.
    expect(planetPlace(m5, 1, 0).place).toBe("exterior");
    // And the zone's starlight comes from the model at the row's own temperature.
    expect(zoneOf(m5).flux).toEqual(habitableZoneFlux(3060).flux);
  });
});

describe("the Sun's planets over another system", () => {
  const SUN = [
    { id: "mercury", name: "Mercury", a: 0.38709927, e: 0.20563593 },
    { id: "venus", name: "Venus", a: 0.72333566, e: 0.00677672 },
    { id: "earth", name: "Earth", a: 1.00000261, e: 0.01671123 },
    { id: "mars", name: "Mars", a: 1.52371034, e: 0.0933941 },
    { id: "jupiter", name: "Jupiter", a: 5.202887, e: 0.04838624 },
  ];

  it("draws Mercury alone around TRAPPIST-1, which fits inside its orbit", () => {
    expect(solarOverlay(SUN, 0.0625).map((o) => o.name)).toEqual(["Mercury"]);
  });

  it("draws those inside the drawing and the next one out", () => {
    expect(solarOverlay(SUN, 1.2).map((o) => o.name)).toEqual([
      "Mercury",
      "Venus",
      "Earth",
      "Mars",
    ]);
    expect(solarOverlay(SUN, 100).map((o) => o.name)).toEqual(SUN.map((o) => o.name));
  });

  it("reaches the planets' farthest points and the zone's edges", () => {
    const p = { a: 1, e: 0.5 } as DiagramPlanet;
    expect(drawingReach([p])).toBe(1.5);
    expect(drawingReach([p], [0.9, 2])).toBe(2);
  });
});

describe("drawing the Sun's planets", () => {
  it("converts their periods from years and radii from km", () => {
    const earth = diagramPlanet(
      planet("Earth", [
        m("radius", 6371.0084, "km", "solar-system"),
        m("semi_major_axis", 1.00000261, "AU", "solar-system"),
        m("eccentricity", 0.01671123, null, "solar-system"),
        m("orbital_period", 1.0000174, "yr", "solar-system"),
      ]),
    );
    expect(earth?.a).toBe(1.00000261);
    expect(earth?.period).toBeCloseTo(365.25 * 1.0000174, 9);
    expect(earth?.radius).toBeCloseTo(0.99889, 4);
    expect(earth?.radiusCalculated).toBe(false);
  });
});

describe("the zone's view in the URL", () => {
  it("keeps only what it knows", () => {
    expect(zoneViewOf({ zone: false, sun: true, star: "k5v" })).toEqual({
      zone: false,
      sun: true,
      star: "K5V",
    });
    expect(zoneViewOf({ zone: true, sun: false, star: "B0V" })).toEqual({});
    expect(zoneViewOf({ zone: "false", sun: "true" })).toEqual({ zone: false, sun: true });
  });

  it("replaces the last view, leaving other parameters", () => {
    expect(withZoneView({ compare: "TRAPPIST-1 e", sun: true }, { star: "M5V" })).toEqual({
      compare: "TRAPPIST-1 e",
      star: "M5V",
    });
  });
});
