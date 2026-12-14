import type { Measurement } from "api/rpc";
import { describe, expect, it } from "vite-plus/test";
import type { Classification, ObjectData } from "#/components/apps/lookup/types";
import { portraitOf } from "./portrait";
import { CLASS_COLORS, photometricColor, starColor } from "./spectral";

/** A SIMBAD type as /classifications returns it, with only the fields the portrait reads. */
function type(
  otype: string,
  path: string[],
  options: { main?: boolean; candidateFor?: string } = {},
) {
  return {
    otype,
    main: options.main ?? false,
    definition: {
      otype,
      description: otype,
      path,
      candidate: !!options.candidateFor,
      candidate_for: options.candidateFor ?? null,
    },
    source: { catalog: "simbad", release: "test", record: "1" },
  } as unknown as Classification;
}

function measurement(quantity: string, value: string | number, catalog = "simbad") {
  return {
    quantity,
    value,
    unit: typeof value === "number" ? "K" : null,
    uncertainty: null,
    source: { catalog, release: "test", record: "1" },
  } as Measurement;
}

const spectralType = (value: string) => measurement("spectral_type", value);

/** A Hipparcos value with its unit and error, as the API gives one. */
function hipparcos(quantity: string, value: number, unit: string, error: number) {
  return {
    ...measurement(quantity, value, "hipparcos"),
    unit,
    uncertainty: { kind: "symmetric", value: error },
  } as Measurement;
}

/** Arcturus's B-V and parallax from Hipparcos (van Leeuwen 2007). */
const ARCTURUS_HIPPARCOS = [
  hipparcos("color_johnson_b_v", 1.239, "mag", 0.006),
  hipparcos("parallax", 88.83, "mas", 0.53),
];

/** An object as GET /objects/{identifier} returns it, with only the fields the portrait reads. */
function object(
  objectType: string | null,
  measurements: Measurement[] = [],
  records: [string, string][] = [],
) {
  return {
    object_type: objectType,
    measurements,
    sources: records.map(([catalog, record]) => ({
      catalog,
      release: "test",
      record,
      match: { method: "catalog_record", confidence: 1 },
    })),
  } as Pick<ObjectData, "object_type" | "measurements" | "sources">;
}

const name = (id: string) => id;

describe("portraitOf", () => {
  it("colors a carbon star by its measured colors, or its class's without them (R Lep)", () => {
    const carbon = [type("C*", ["*", "Ev*", "C*"], { main: true })];
    const colors = [
      measurement("color_johnson_b_v", 2.7, "hipparcos"),
      measurement("color_cousins_v_i", 2.7, "hipparcos"),
    ];
    const measured = portraitOf(object("star", [spectralType("C7,6e"), ...colors]), carbon, name);
    if (measured?.kind !== "stars") throw new Error("expected stars");
    expect(measured.title).toBe("A carbon star");
    expect(measured.stars[0].color).toEqual(photometricColor(2.7, 2.7));
    expect(measured.basis).toContainEqual({
      label: "colors",
      value: "B−V 2.7, V−I 2.7",
      catalog: "Hipparcos",
    });

    const bare = portraitOf(object("star", [spectralType("C-N5")]), carbon, name);
    if (bare?.kind !== "stars") throw new Error("expected stars");
    const { bv, vi } = CLASS_COLORS.carbon;
    expect(bare.stars[0].color).toEqual(photometricColor(bv, vi));
    expect(bare.basis).toContainEqual({
      label: "the colors of",
      value: "cool carbon stars",
      catalog: "Hipparcos medians",
    });

    const warm = portraitOf(object("star", [spectralType("C-R2")]), carbon, name);
    if (warm?.kind !== "stars") throw new Error("expected stars");
    expect(warm.stars[0].color).toEqual(
      photometricColor(CLASS_COLORS.warm_carbon.bv, CLASS_COLORS.warm_carbon.vi),
    );
  });

  it("keeps a model spectrum's color for an ordinary star with measured colors (Betelgeuse)", () => {
    const colors = [
      measurement("color_johnson_b_v", 1.5, "hipparcos"),
      measurement("color_cousins_v_i", 2.32, "hipparcos"),
    ];
    const portrait = portraitOf(object("star", [spectralType("M1-M2Ia-Iab"), ...colors]), [], name);
    if (portrait?.kind !== "stars") throw new Error("expected stars");
    expect(portrait.stars[0].color).toEqual(starColor(portrait.stars[0].temperature, "supergiant"));
    expect(portrait.basis.some((b) => b.label.includes("colors"))).toBe(false);
  });

  it("colors a giant as a giant of its type, by its luminosity class or SIMBAD type", () => {
    // Arcturus: K1.5III, no published temperature, no emission lines for its Fe-0.5.
    const arcturus = portraitOf(object("star", [spectralType("K1.5IIIFe-0.5")]), [], name);
    if (arcturus?.kind !== "stars") throw new Error("expected stars");
    expect(Math.round(arcturus.stars[0].temperature)).toBe(4487);
    expect(arcturus.stars[0].flares).toBe(false);
    expect(arcturus.stars[0].color).toEqual(starColor(arcturus.stars[0].temperature, "giant"));

    // A type with no luminosity class takes the size its SIMBAD type gives.
    const giant = [type("RG*", ["*", "Ev*", "RG*"], { main: true })];
    const typed = portraitOf(object("star", [spectralType("K1.5")]), giant, name);
    if (typed?.kind !== "stars") throw new Error("expected stars");
    expect(typed.stars[0]).toMatchObject({
      size: "giant",
      temperature: arcturus.stars[0].temperature,
    });
  });

  it("draws a single star within 70 pc at the temperature its measured B-V gives (Arcturus)", () => {
    const portrait = portraitOf(
      object("star", [spectralType("K1.5IIIFe-0.5"), ...ARCTURUS_HIPPARCOS]),
      [],
      name,
    );
    if (portrait?.kind !== "stars") throw new Error("expected stars");
    // Its type reads as 4,487 K; its B-V on the giants' models as about 4,300 K, near its
    // measured 4,286 K (Heiter et al. 2015).
    expect(portrait.stars[0].temperature).toBeGreaterThan(4250);
    expect(portrait.stars[0].temperature).toBeLessThan(4350);
    expect(portrait.stars[0].color).toEqual(starColor(portrait.stars[0].temperature, "giant"));
    expect(portrait.basis).toContainEqual({
      label: "color",
      value: "B−V 1.239",
      catalog: "Hipparcos",
    });

    // A published temperature still leads.
    const published = portraitOf(
      object("star", [
        spectralType("K1.5IIIFe-0.5"),
        ...ARCTURUS_HIPPARCOS,
        measurement("effective_temperature", 4286, "literature"),
      ]),
      [],
      name,
    );
    if (published?.kind !== "stars") throw new Error("expected stars");
    expect(published.stars[0].temperature).toBe(4286);
    expect(published.basis.some((b) => b.label === "color")).toBe(false);
  });

  it("keeps a type's temperature where a B-V can't be trusted", () => {
    const typeOnly = (measurements: Measurement[]) => {
      const portrait = portraitOf(
        object("star", [spectralType("K1.5III"), ...measurements]),
        [],
        name,
      );
      if (portrait?.kind !== "stars") throw new Error("expected stars");
      return Math.round(portrait.stars[0].temperature);
    };
    // Beyond 70 pc, where dust may redden it.
    expect(
      typeOnly([
        hipparcos("color_johnson_b_v", 1.239, "mag", 0.006),
        hipparcos("parallax", 12, "mas", 0.5),
      ]),
    ).toBe(4487);
    // Too uncertain a B-V, or a parallax under 5 sigma.
    expect(
      typeOnly([
        hipparcos("color_johnson_b_v", 1.239, "mag", 0.08),
        hipparcos("parallax", 88.83, "mas", 0.53),
      ]),
    ).toBe(4487);
    expect(
      typeOnly([
        hipparcos("color_johnson_b_v", 1.239, "mag", 0.006),
        hipparcos("parallax", 20, "mas", 5),
      ]),
    ).toBe(4487);
    // Redder than the giants' models get on their hot side.
    expect(
      typeOnly([
        hipparcos("color_johnson_b_v", 1.9, "mag", 0.006),
        hipparcos("parallax", 88.83, "mas", 0.53),
      ]),
    ).toBe(4487);
  });

  it("names an S star as one, and gives a pair's colors to neither star", () => {
    const s = portraitOf(object("star", [spectralType("S4,7e")]), [], name);
    expect(s).toMatchObject({ kind: "stars", title: "An S-type star" });
    const colors = [
      measurement("color_johnson_b_v", 3, "hipparcos"),
      measurement("color_cousins_v_i", 3, "hipparcos"),
    ];
    const pair = portraitOf(object("multiple_star", [spectralType("C5+B9V"), ...colors]), [], name);
    if (pair?.kind !== "stars") throw new Error("expected stars");
    const { bv, vi } = CLASS_COLORS.carbon;
    expect(pair.stars[0].color).toEqual(photometricColor(bv, vi));
  });

  it("draws an LBV blue, from its spectral type (the Pistol Star)", () => {
    const portrait = portraitOf(
      object("star", [spectralType("LBV")]),
      [type("s*b", ["*", "Ma*", "sg*", "s*b"], { main: true })],
      name,
    );
    expect(portrait).toMatchObject({ kind: "stars", title: "A luminous blue variable" });
    if (portrait?.kind !== "stars") throw new Error("expected stars");
    const [r, , b] = portrait.stars[0].color;
    expect(b).toBeGreaterThan(r);
  });

  it("decides what an object is from its main type, not a secondary one (eta Car)", () => {
    const portrait = portraitOf(
      object("star", [spectralType("LBV")]),
      [
        type("s*b", ["*", "Ma*", "sg*", "s*b"], { main: true }),
        // One paper's claim, as eta Car carries.
        type("Psr", ["*", "Ma*", "N*", "Psr"]),
      ],
      name,
    );
    expect(portrait?.kind).toBe("stars");
  });

  it("draws a pulsar when that is the main type", () => {
    const portrait = portraitOf(
      object("star"),
      [type("Psr", ["*", "Ma*", "N*", "Psr"], { main: true })],
      name,
    );
    expect(portrait).toMatchObject({ kind: "neutron_star", pulsar: true });
  });

  it("draws a black hole from its canonical type or main SIMBAD type", () => {
    expect(portraitOf(object("black_hole"), [], name)?.kind).toBe("black_hole");
    const candidate = portraitOf(
      object(null),
      [type("BH?", ["grv", "BH"], { main: true, candidateFor: "BH" })],
      name,
    );
    expect(candidate).toMatchObject({ kind: "black_hole", candidate: true });
  });

  it("sizes a star by its main candidate type when nothing confirmed does (Stephenson 2-18)", () => {
    const st218 = [
      type("s?r", ["*", "Ma*", "sg*", "s*r"], { main: true, candidateFor: "s*r" }),
      type("*", ["*"]),
    ];
    const portrait = portraitOf(
      object("star", [measurement("effective_temperature", 3200, "literature")]),
      st218,
      name,
    );
    if (portrait?.kind !== "stars") throw new Error("expected stars");
    expect(portrait.stars[0].size).toBe("supergiant");
    expect(portrait.title).toBe("A supergiant candidate");
    expect(portrait.basis).toContainEqual({
      label: "SIMBAD type",
      value: "s?r, s?r",
      catalog: "simbad",
    });

    // A confirmed type settles the size first, and a secondary candidate type never does.
    const giant = portraitOf(object("star"), [...st218, type("RG*", ["*", "RG*"])], name);
    expect(giant?.kind === "stars" && giant.stars[0].size).toBe("giant");
    const secondary = portraitOf(
      object("star"),
      [
        type("*", ["*"], { main: true }),
        type("s?r", ["*", "Ma*", "sg*", "s*r"], { candidateFor: "s*r" }),
      ],
      name,
    );
    expect(secondary?.kind === "stars" && secondary.stars[0].size).not.toBe("supergiant");
  });

  it("colors a star known only to Gaia by DR4's model temperature, ESA's preferred first", () => {
    const model = (value: number, basis: string, note: string) =>
      ({
        ...measurement("effective_temperature_estimated", value, "gaia-dr4"),
        basis,
        note,
      }) as Measurement;
    const gspPhot = model(2831.86, "GSP-Phot (MARCS library)", "A model estimate.");
    const ucd = model(
      2837.0964,
      "ESP-UCD",
      "A model estimate. ESA's preferred value for this source.",
    );
    const portrait = portraitOf(object("star", [gspPhot, ucd]), [], name);
    expect(portrait?.kind).toBe("stars");
    if (portrait?.kind !== "stars") return;
    // Nothing gives it a size, so it's drawn as a dwarf.
    expect(portrait.stars[0].color).toEqual(starColor(2837.0964, "dwarf"));
    expect(portrait.basis).toEqual([
      { label: "model temperature", value: "2837.0964 K", catalog: "gaia-dr4" },
    ]);
    expect(portrait.title).toBe("A star");
    // A spectral type, a published temperature or a telling SIMBAD type comes first.
    const typed = portraitOf(object("star", [spectralType("M5.5Ve"), ucd]), [], name);
    expect(typed?.basis.map((b) => b.label)).toEqual(["spectral type"]);
    const published = portraitOf(
      object("star", [measurement("effective_temperature", 3000), ucd]),
      [],
      name,
    );
    expect(published?.basis.map((b) => b.label)).toEqual(["effective temperature"]);
    const dwarf = portraitOf(
      object("star", [ucd]),
      [type("WD*", ["*", "WD*"], { main: true })],
      name,
    );
    expect(dwarf?.basis.map((b) => b.label)).toEqual(["SIMBAD type"]);
  });

  it("draws nothing for an object whose canonical type isn't stellar", () => {
    // SIMBAD files planets under `*`, and M31 carries a stray `*`.
    expect(
      portraitOf(object("planet"), [type("Pl", ["*", "Pl"], { main: true })], name),
    ).toBeNull();
    expect(
      portraitOf(object("galaxy"), [type("*", ["*"]), type("G", ["G"], { main: true })], name),
    ).toBeNull();
  });

  it("adds flares from a secondary type (Proxima Centauri)", () => {
    const portrait = portraitOf(
      object("star", [spectralType("M5.5Ve")]),
      [type("PM*", ["*", "PM*"], { main: true }), type("Er*", ["*", "V*", "Er*"])],
      name,
    );
    expect(portrait).toMatchObject({ kind: "stars", title: "A red dwarf with flares" });
  });

  it("draws the Sun from reference values, which no catalog publishes for it", () => {
    const portrait = portraitOf(object("star", [], [["cns5", "0"]]), [], name);
    expect(portrait).toMatchObject({
      kind: "stars",
      title: "A yellow dwarf",
      basis: [
        { label: "spectral type", value: "G2V", catalog: "NASA Sun Fact Sheet" },
        { label: "effective temperature", value: "5772 K", catalog: "IAU 2015 Resolution B3" },
      ],
    });
    if (portrait?.kind !== "stars") throw new Error("expected stars");
    expect(portrait.stars[0]).toMatchObject({ temperature: 5772, size: "dwarf" });
  });

  it("prefers a catalog's own values for the Sun, and uses the Sun's only for the Sun", () => {
    const sun = portraitOf(
      object("star", [measurement("effective_temperature", 5780, "other")], [["cns5", "0"]]),
      [],
      name,
    );
    expect(sun).toMatchObject({
      basis: [
        { label: "spectral type", catalog: "NASA Sun Fact Sheet" },
        { label: "effective temperature", value: "5780 K", catalog: "other" },
      ],
    });
    // Another CNS5 star with nothing published is still drawn white.
    const other = portraitOf(object("star", [], [["cns5", "1"]]), [], name);
    expect(other).toMatchObject({ basis: [] });
    if (other?.kind !== "stars") throw new Error("expected stars");
    expect(other.stars[0].color).toEqual([1, 1, 1]);
  });
});
