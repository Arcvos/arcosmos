import { describe, expect, it } from "vite-plus/test";
import { besideSunOf, type Answer } from "./starObject";

/** A star's answer, with its measurements and its SIMBAD types. */
function found(
  measurements: { quantity: string; value: number; unit: string }[],
  otype = "*",
): Answer {
  return {
    id: "a-star",
    status: "found",
    body: {
      data: {
        id: "a-star",
        canonical_name: "A star",
        object_type: "star",
        sources: [],
        relations: [],
        derived: [],
        measurements: measurements.map((m) => ({
          ...m,
          uncertainty: null,
          limit: null,
          basis: "FLAME",
          source: { catalog: "gaia-dr4", release: null },
        })),
      },
      metadata: { catalogs: [] },
    },
    classifications: {
      data: [
        {
          otype,
          main: true,
          definition: { path: ["*", otype], description: "A type" },
          source: { catalog: "simbad" },
        },
      ],
    },
  } as unknown as Answer;
}

const PUBLISHED = { quantity: "radius", value: 1.7, unit: "R_sun" };
const MODEL = { quantity: "radius_estimated", value: 0.18, unit: "R_sun" };

describe("besideSunOf", () => {
  it("gives a star with a radius, as the comparison draws it", () => {
    expect(besideSunOf("a-star", found([PUBLISHED]))).toMatchObject({
      kind: "body",
      radius: { value: 1.7 },
      look: { kind: "star" },
    });
    expect(besideSunOf("a-star", found([MODEL]))).toMatchObject({ radius: { kind: "model" } });
  });

  it("gives nothing for a star the comparison can't draw", () => {
    expect(besideSunOf("a-star", found([]))).toBeNull();
    // Gaia DR4's model radius isn't used for a white dwarf.
    expect(besideSunOf("a-star", found([MODEL], "WD*"))).toBeNull();
  });

  it("is pending from the pick until the object is in", () => {
    expect(besideSunOf("a-star", null)).toBe("pending");
    expect(besideSunOf("a-star", { id: "a-star", status: "pending" })).toBe("pending");
  });

  it("gives nothing where there's no object, or it didn't load", () => {
    expect(besideSunOf(null, null)).toBeNull();
    const failed: Answer = { id: "a-star", status: "error", message: "Not now" };
    expect(besideSunOf("a-star", failed)).toBeNull();
  });
});
