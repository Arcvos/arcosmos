import { habitableZonePlace } from "@arcosmos/astronomy";
import { describe, expect, it } from "vite-plus/test";
import {
  bandEdges,
  BAND_TEMPERATURES,
  boxOf,
  census,
  distancesDiffer,
  HOME,
  indexOfId,
  inView,
  NO_FILTERS,
  PLACES,
  placePlanets,
  sizeOf,
  sizeOfRadius,
  starlightDiffers,
  starlightFromOrbit,
  toData,
  toScreen,
  visibility,
  WHOLE,
  zoomAbout,
  type Rect,
} from "./chart";
import { textCell } from "#/lib/csv";
import { CSV_COLUMNS, selectionCsv } from "./export";
import { NO_LIMIT, QUANTITIES, UPPER_LIMIT, type Column, type Planets } from "./planets";
import { filtersOf, parseSearch, selectionOf, selectionParam, sizesOf } from "./search";

interface TestPlanet {
  name: string;
  starlight?: number;
  temperature?: number;
  radius?: number;
  radiusCalculated?: boolean;
  starlightCalculated?: boolean;
  starlightLimit?: boolean;
  /** Its star's derived distance. */
  distancePc?: number;
  /** The archive's, where it differs. */
  archivePc?: number;
  method?: string;
}

/** A stream's worth of planets, every other value missing. */
function planetsOf(list: TestPlanet[]): Planets {
  const n = list.length;
  const column = (): Column => ({
    value: new Float64Array(n).fill(NaN),
    plus: new Float64Array(n).fill(NaN),
    minus: new Float64Array(n).fill(NaN),
    limit: new Uint8Array(n),
    calculated: new Uint8Array(n),
  });
  const values = Object.fromEntries(QUANTITIES.map((q) => [q, column()])) as Planets["values"];
  list.forEach((p, i) => {
    values.insolation_flux.value[i] = p.starlight ?? NaN;
    values.insolation_flux.limit[i] = p.starlightLimit ? UPPER_LIMIT : NO_LIMIT;
    values.insolation_flux.calculated[i] = p.starlightCalculated ? 1 : 0;
    values.host_effective_temperature.value[i] = p.temperature ?? NaN;
    values.radius.value[i] = p.radius ?? NaN;
    values.radius.calculated[i] = p.radiusCalculated ? 1 : 0;
    values.distance.value[i] = p.archivePc ?? p.distancePc ?? NaN;
  });
  return {
    count: n,
    id: list.map((_, i) => `id-${i}`),
    name: list.map((p) => p.name),
    hostId: list.map(() => null),
    hostName: list.map(() => null),
    values,
    hostDistance: {
      value: Float64Array.from(list, (p) => p.distancePc ?? NaN),
      uncertainty: new Float64Array(n).fill(NaN),
      method: list.map((p) => (p.distancePc ? "parallax" : null)),
      catalog: list.map((p) => (p.distancePc ? "simbad" : null)),
    },
    massBasis: list.map(() => null),
    method: list.map((p) => p.method ?? null),
    year: list.map(() => null),
    catalogs: [],
    bytes: 0,
  };
}

const SAMPLE = planetsOf([
  {
    name: "Earth twin",
    starlight: 1,
    temperature: 5772,
    radius: 1,
    distancePc: 10,
    method: "transit",
  },
  {
    name: "Hot giant",
    starlight: 900,
    temperature: 6000,
    radius: 12,
    distancePc: 300,
    method: "transit",
  },
  {
    name: "Cold sub-Neptune",
    starlight: 0.05,
    temperature: 4000,
    radius: 3,
    distancePc: 30,
    method: "radial_velocity",
  },
  {
    name: "Estimated",
    starlight: 0.9,
    temperature: 4900,
    radius: 1.2,
    radiusCalculated: true,
    distancePc: 15,
    method: "radial_velocity",
  },
  {
    name: "Brown-dwarf host",
    starlight: 0.5,
    temperature: 2000,
    radius: 1.1,
    distancePc: 12,
    method: "transit",
  },
  { name: "No starlight", temperature: 5000, radius: 1 },
  { name: "Only a limit", starlight: 2, starlightLimit: true, temperature: 5000 },
  {
    name: "=formula",
    starlight: 1.1,
    temperature: 5600,
    starlightCalculated: true,
    distancePc: 40,
    method: "transit",
  },
]);

describe("sizes", () => {
  it("draws the boundaries where the plan does", () => {
    expect(sizeOfRadius(1.6)).toBe("rocky");
    expect(sizeOfRadius(1.61)).toBe("between");
    expect(sizeOfRadius(6)).toBe("between");
    expect(sizeOfRadius(6.01)).toBe("giant");
    expect(sizeOfRadius(NaN)).toBe("unmeasured");
    expect(sizeOfRadius(0)).toBe("unmeasured");
  });

  it("counts a calculated radius as unmeasured unless asked", () => {
    const p = placePlanets(SAMPLE);
    const i = indexOfId(p, "id-3");
    expect(sizeOf(p, i, NO_FILTERS)).toBe("unmeasured");
    expect(sizeOf(p, i, { ...NO_FILTERS, calculatedRadii: true })).toBe("rocky");
  });
});

describe("placePlanets", () => {
  const p = placePlanets(SAMPLE);

  it("plots only a measured starlight with a host temperature", () => {
    expect(p.count).toBe(6);
    expect(p.unplotted).toBe(2);
    expect(indexOfId(p, "id-5")).toBe(-1);
    expect(indexOfId(p, "id-6")).toBe(-1);
  });

  it("places each planet by the package's zone", () => {
    for (let i = 0; i < p.count; i++) {
      const row = p.rows[i];
      const s = SAMPLE.values.insolation_flux.value[row];
      const t = SAMPLE.values.host_effective_temperature.value[row];
      expect(PLACES[p.place[i]]).toBe(habitableZonePlace(s, t));
    }
    expect(PLACES[p.place[indexOfId(p, "id-0")]]).toBe("conservative");
    expect(PLACES[p.place[indexOfId(p, "id-1")]]).toBe("interior");
    expect(PLACES[p.place[indexOfId(p, "id-2")]]).toBe("exterior");
  });

  it("marks stars outside the model's range", () => {
    expect(p.clamped[indexOfId(p, "id-4")]).toBe(1);
    expect(p.clamped[indexOfId(p, "id-0")]).toBe(0);
  });

  it("converts distances to light-years", () => {
    expect(p.distanceLy[indexOfId(p, "id-0")]).toBeCloseTo(32.6156, 3);
  });
});

describe("filters and counts", () => {
  const p = placePlanets(SAMPLE);
  const shown = (mask: Uint8Array) =>
    [...mask].flatMap((on, i) => (on ? [SAMPLE.name[p.rows[i]]] : []));

  it("shows everything with no filters", () => {
    expect(shown(visibility(p, NO_FILTERS))).toHaveLength(p.count);
  });

  it("filters by size, method, distance and calculated starlight", () => {
    expect(shown(visibility(p, { ...NO_FILTERS, sizes: ["rocky"] }))).toEqual([
      "Earth twin",
      "Brown-dwarf host",
    ]);
    expect(shown(visibility(p, { ...NO_FILTERS, method: "radial_velocity" }))).toEqual([
      "Cold sub-Neptune",
      "Estimated",
    ]);
    expect(shown(visibility(p, { ...NO_FILTERS, maxDistanceLy: 40 }))).toEqual([
      "Earth twin",
      "Brown-dwarf host",
    ]);
    expect(shown(visibility(p, { ...NO_FILTERS, hideCalculatedStarlight: true }))).not.toContain(
      "=formula",
    );
  });

  it("counts by zone and size, and inside a box", () => {
    const mask = visibility(p, NO_FILTERS);
    const box = boxOf(Math.log10(2), 5000, Math.log10(0.5), 7000);
    const c = census(p, mask, NO_FILTERS, box);
    expect(c.total).toBe(6);
    expect(c.conservative).toBeGreaterThanOrEqual(1);
    expect(c.optimistic).toBeGreaterThanOrEqual(c.conservative);
    expect(c.bySize.rocky.conservative).toBeGreaterThanOrEqual(1);
    expect(c.clamped).toBe(1);
    // Earth twin and "=formula" lie in the box; the estimated one's star is too cool.
    expect(c.selected?.total).toBe(2);
    const sizes = Object.values(c.bySize).reduce((n, s) => n + s.total, 0);
    expect(sizes).toBe(c.total);
  });
});

describe("the band", () => {
  it("orders its edges from most starlight to least at every temperature", () => {
    const e = bandEdges();
    BAND_TEMPERATURES.forEach((_, i) => {
      expect(e.recentVenus[i]).toBeGreaterThan(e.runawayGreenhouse[i]);
      expect(e.runawayGreenhouse[i]).toBeGreaterThan(e.maximumGreenhouse[i]);
      expect(e.maximumGreenhouse[i]).toBeGreaterThan(e.earlyMars[i]);
    });
  });

  it("moves the runaway edge with the planet's mass", () => {
    const light = bandEdges(0.1).runawayGreenhouse[0];
    const heavy = bandEdges(5).runawayGreenhouse[0];
    expect(heavy).toBeGreaterThan(light);
  });
});

describe("the view", () => {
  const rect: Rect = { left: 60, top: 20, width: 800, height: 500 };

  it("round-trips a point to the screen and back", () => {
    const [sx, sy] = toScreen(HOME, rect, 0, 5000);
    const [x, y] = toData(HOME, rect, sx, sy);
    expect(x).toBeCloseTo(0, 10);
    expect(y).toBeCloseTo(5000, 8);
  });

  it("puts more starlight on the left", () => {
    const [left] = toScreen(HOME, rect, Math.log10(4), 5000);
    const [right] = toScreen(HOME, rect, Math.log10(0.1), 5000);
    expect(left).toBeLessThan(right);
  });

  it("keeps the point it zooms about where it is", () => {
    const before = toData(HOME, rect, rect.left + 0.3 * rect.width, rect.top + 0.7 * rect.height);
    const zoomed = zoomAbout(HOME, 0.3, 0.7, 2);
    const after = toData(zoomed, rect, rect.left + 0.3 * rect.width, rect.top + 0.7 * rect.height);
    expect(after[0]).toBeCloseTo(before[0], 10);
    expect(after[1]).toBeCloseTo(before[1], 8);
    expect(zoomed.x0 - zoomed.x1).toBeCloseTo((HOME.x0 - HOME.x1) / 2, 10);
  });

  it("opens on the zone and the Earth, and the whole view holds it", () => {
    expect(inView(HOME, 0, 5772)).toBe(true);
    expect(inView(WHOLE, HOME.x0, HOME.y1)).toBe(true);
  });
});

describe("the search", () => {
  it("keeps only what it knows", () => {
    expect(
      parseSearch({
        q: "TRAPPIST-1",
        sizes: "rocky,planetoid,giant",
        calcr: "true",
        calc: "show",
        method: "telepathy",
        ly: "50",
        masses: true,
        other: "x",
      }),
    ).toEqual({ q: "TRAPPIST-1", sizes: "rocky,giant", calcr: true, ly: 50, masses: true });
  });

  it("treats every size, or none known, as no filter", () => {
    expect(sizesOf("rocky,between,giant,unmeasured")).toBeNull();
    expect(sizesOf("planetoid")).toBeNull();
    expect(sizesOf("giant,rocky")).toEqual(["rocky", "giant"]);
  });

  it("turns the search into filters", () => {
    expect(filtersOf({ sizes: "rocky", calc: "hide", method: "transit", ly: 20 })).toEqual({
      sizes: ["rocky"],
      calculatedRadii: false,
      hideCalculatedStarlight: true,
      method: "transit",
      maxDistanceLy: 20,
    });
  });

  it("writes a selection as starlight and temperature, and reads it back", () => {
    const box = boxOf(Math.log10(1.7), 3000, Math.log10(0.2), 6000);
    const param = selectionParam(box);
    expect(param).toBe("1.7,0.2,3000,6000");
    const back = selectionOf(param);
    expect(back?.xLo).toBeCloseTo(box.xLo, 10);
    expect(back?.yHi).toBe(6000);
    expect(selectionOf("1,1,3000,6000")).toBeNull();
    expect(selectionOf("1,-2,3000,6000")).toBeNull();
  });
});

describe("distance", () => {
  // Lalande 21185, as the archive and SIMBAD's parallax place it.
  const p = placePlanets(
    planetsOf([
      { name: "GJ 411 b", starlight: 3.13, temperature: 3719, distancePc: 2.546, archivePc: 5.676 },
      { name: "Nowhere b", starlight: 1, temperature: 5000 },
    ]),
  );

  it("filters by the star's derived distance, not the archive's", () => {
    expect([...visibility(p, { ...NO_FILTERS, maxDistanceLy: 10 })]).toEqual([1, 0]);
    expect([...visibility(p, { ...NO_FILTERS, maxDistanceLy: 5 })]).toEqual([0, 0]);
  });

  it("writes both to the CSV", () => {
    const [header, row] = selectionCsv(p, visibility(p, NO_FILTERS), null)
      .split("\r\n")
      .map((line) => line.split(","));
    expect(row[header.indexOf("distance_pc")]).toBe("5.676");
    expect(row[header.indexOf("host_distance_pc")]).toBe("2.546");
    expect(row[header.indexOf("host_distance_catalog")]).toBe("simbad");
  });

  it("shows both only past 5%", () => {
    expect(distancesDiffer(5.676, 2.546)).toBe(true);
    expect(distancesDiffer(10.4, 10)).toBe(false);
    expect(distancesDiffer(NaN, 10)).toBe(false);
    expect(distancesDiffer(10, NaN)).toBe(false);
  });
});

describe("the CSV", () => {
  const p = placePlanets(SAMPLE);
  const mask = visibility(p, NO_FILTERS);

  it("has a header and a row per shown planet in the box", () => {
    const box = boxOf(Math.log10(2), 5000, Math.log10(0.5), 7000);
    const lines = selectionCsv(p, mask, box).trimEnd().split("\r\n");
    expect(lines[0]).toBe(CSV_COLUMNS.join(","));
    expect(lines).toHaveLength(3);
    expect(lines[1].startsWith("Earth twin,,id-0,,1,,,false,5772,")).toBe(true);
    expect(lines[1]).toContain(",conservative,true,true,false,10,transit,");
  });

  it("keeps a name from being read as a formula", () => {
    expect(textCell("=formula")).toBe("'=formula");
    expect(textCell('a "quoted", name')).toBe('"a ""quoted"", name"');
    expect(selectionCsv(p, mask, null)).toContain("'=formula");
  });
});

describe("starlight from the orbit", () => {
  it("is L / a² in Earth's units", () => {
    expect(starlightFromOrbit(0, 1)).toBe(1);
    expect(starlightFromOrbit(1, 2)).toBeCloseTo(2.5, 12);
    expect(starlightFromOrbit(NaN, 1)).toBeNaN();
  });

  it("differs only past 20%", () => {
    expect(starlightDiffers(1, 1.19)).toBe(false);
    expect(starlightDiffers(1, 1.21)).toBe(true);
    expect(starlightDiffers(1, NaN)).toBe(false);
  });
});
