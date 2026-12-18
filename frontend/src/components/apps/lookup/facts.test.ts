import type { Measurement } from "api/rpc";
import { describe, expect, it } from "vite-plus/test";
import { keyFacts } from "./facts";
import type { ObjectData } from "./types";

function measurement(
  quantity: string,
  value: string | number,
  unit: string | null,
  catalog: string,
) {
  return {
    quantity,
    value,
    unit,
    uncertainty: null,
    limit: null,
    note: null,
    basis: null,
    source: { catalog, release: "test", record: "1" },
  } as unknown as Measurement;
}

const star = (measurements: Measurement[]) =>
  ({ object_type: "star", measurements, derived: [], sources: [] }) as unknown as ObjectData;

/** Gaia DR4's model values for Sirius B, and a mass as another white dwarf has. */
const MODELS = [
  measurement("effective_temperature_estimated", 3494.6, "K", "gaia-dr4"),
  measurement("radius_estimated", 0.1546, "R_sun", "gaia-dr4"),
  measurement("mass_estimated", 0.297, "M_sun", "gaia-dr4"),
];

const labels = (measurements: Measurement[], whiteDwarf: boolean) =>
  keyFacts(star(measurements), [], { whiteDwarf }).map((f) => f.label);

describe("keyFacts", () => {
  it("shows Gaia DR4's model values where nothing is measured", () => {
    expect(labels(MODELS, false)).toEqual(["Temp. (model)", "Radius (model)", "Mass (model)"]);
  });

  it("shows none of them for a white dwarf, only what is measured", () => {
    expect(labels(MODELS, true)).toEqual([]);
    const measured = [
      measurement("effective_temperature", 25922, "K", "literature"),
      measurement("radius", 0.00802, "R_sun", "literature"),
    ];
    expect(labels([...MODELS, ...measured], true)).toEqual(["Temperature", "Radius"]);
  });
});
