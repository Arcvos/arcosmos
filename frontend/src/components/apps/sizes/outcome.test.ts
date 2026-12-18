import { describe, expect, it } from "vite-plus/test";
import type { Measurement } from "api/rpc";
import type { Classification, ObjectData } from "#/components/apps/lookup/types";
import { comparisonArticle } from "./article";
import { outcomeOf, type Side } from "./outcome";

const type = (otype: string, path: string[]): Classification =>
  ({
    otype,
    main: true,
    definition: { path, description: "A type" },
    source: { catalog: "simbad" },
  }) as never;

/** A star DR4 measures as it does HD 210716, a K5 giant, at 88.9 R☉. */
function side(types: Classification[], more: Partial<Measurement>[] = []): Side {
  const m = (quantity: string, value: number, unit: string) => ({
    quantity,
    value,
    unit,
    uncertainty: null,
    limit: null,
    source: { catalog: "gaia-dr4", release: null },
  });
  const object = {
    id: "a-star",
    canonical_name: "A star",
    object_type: "star",
    sources: [],
    relations: [],
    derived: [
      { quantity: "distance", value: 859, unit: "pc", uncertainty: null, inputs: [] },
      {
        quantity: "radius",
        value: 88.9,
        unit: "R_sun",
        uncertainty: { kind: "symmetric", value: 2 },
        method: "estimated_angular_diameter_and_parallax",
        inputs: [],
      },
    ],
    measurements: [
      m("parallax", 1.1111626235689942, "mas"),
      m("magnitude_gaia_g", 7.506701, "mag"),
      m("magnitude_gaia_bp", 8.2646475, "mag"),
      m("magnitude_gaia_rp", 6.6358943, "mag"),
      m("distance_estimated", 851.0396, "pc"),
      m("extinction_gaia_g_estimated", 0.1196, "mag"),
      m("reddening_gaia_bp_rp_estimated", 0.0593, "mag"),
      ...more,
    ],
  } as unknown as ObjectData;
  return {
    query: "A star",
    object: { data: object, metadata: { catalogs: [{ id: "gaia-dr4", name: "Gaia DR4" }] } },
    classifications: { data: types },
  } as unknown as Side;
}

const UNTYPED = [type("*", ["*"])];

function body(s: Side) {
  const outcome = outcomeOf(s);
  if (outcome.kind !== "body" || outcome.look.kind !== "star") throw new Error("not drawn");
  return { ...outcome, star: outcome.look.star };
}

describe("a star with no published type", () => {
  it("is drawn as the kind its color and brightness say, marked as an estimate", () => {
    const drawn = body(side(UNTYPED));
    expect(drawn.estimate?.title).toBe("Likely a red giant");
    expect(drawn.star.size).toBe("giant");
  });

  it("keeps the radius it would have had", () => {
    expect(body(side(UNTYPED)).radius).toMatchObject({ kind: "derived", value: 88.9 });
  });

  it("is said to be an estimate in the article", () => {
    const { object, catalogs, radius } = body(side(UNTYPED));
    const star = { object, catalogs, radius, classifications: UNTYPED, body: "star" as const };
    const other = { ...star, object: { ...object, id: "another" } };
    const about = comparisonArticle([star, other])!.about[0].sentences;
    expect(about[0]).toContain("A star is likely a red giant");
    expect(about[1]).toBe("The type is Arcosmos's estimate, from its color and brightness.");
  });
});

describe("a white dwarf", () => {
  const value = (quantity: string, value: number | string, unit: string | null, catalog: string) =>
    ({
      quantity,
      value,
      unit,
      uncertainty: null,
      basis: "FLAME",
      source: { catalog, release: null },
    }) as never;
  const model = value("radius_estimated", 0.182, "R_sun", "gaia-dr4");
  const noRadius = (s: Side) => {
    const { object } = s;
    if ("data" in object) object.data.derived = [];
    return s;
  };

  it("isn't drawn at Gaia DR4's model radius, and says why", () => {
    const spectral = value("spectral_type", "DA2.9", null, "simbad");
    for (const s of [
      side(UNTYPED, [model, spectral]),
      side([type("WD*", ["*", "WD*"])], [model]),
    ]) {
      expect(outcomeOf(noRadius(s))).toMatchObject({
        kind: "problem",
        title: "No radius is known for A star",
        text: expect.stringContaining("its models have no white dwarfs among them"),
      });
    }
  });

  it("is the only star that isn't", () => {
    expect(outcomeOf(noRadius(side(UNTYPED, [model])))).toMatchObject({
      kind: "body",
      radius: { kind: "model", value: 0.182 },
    });
  });
});

describe("a star with a published type", () => {
  it("is drawn by it, with no estimate", () => {
    const drawn = body(
      side(
        [type("*", ["*"])],
        [
          {
            quantity: "spectral_type",
            value: "M2V",
            source: { catalog: "simbad", release: null },
          } as never,
        ],
      ),
    );
    expect(drawn.estimate).toBeNull();
    expect(drawn.star.size).toBe("dwarf");
  });

  it("is drawn by its SIMBAD type too", () => {
    const drawn = body(side([type("sg*", ["*", "Ev*", "sg*"])]));
    expect(drawn.estimate).toBeNull();
    expect(drawn.star.size).toBe("supergiant");
  });
});
