import type { Measurement } from "api/rpc";
import { describe, expect, it } from "vite-plus/test";
import type { Classification, ObjectData } from "#/components/apps/lookup/types";
import { portraitOf } from "./portrait";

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
