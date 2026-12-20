import { describe, expect, it } from "vite-plus/test";
import { mayBeNearby } from "./reach";

const distance = (value: number) => [{ quantity: "distance", value, unit: "pc" }];

describe("mayBeNearby", () => {
  it("takes a star with a record in a nearby-stars catalog, or within the table's reach", () => {
    const cns5 = [{ catalog: "simbad" }, { catalog: "cns5" }];
    expect(mayBeNearby({ object_type: "star", sources: cns5, derived: [] })).toBe(true);
    const simbad = [{ catalog: "simbad" }];
    const at = (pc: number) => ({ object_type: "star", sources: simbad, derived: distance(pc) });
    expect(mayBeNearby(at(48.3))).toBe(true);
    expect(mayBeNearby(at(172))).toBe(false);
    expect(mayBeNearby({ object_type: "star", sources: simbad, derived: [] })).toBe(false);
  });

  it("leaves a planet to its star", () => {
    const near = { sources: [{ catalog: "cns5" }], derived: distance(1.3) };
    expect(mayBeNearby({ object_type: "planet", ...near })).toBe(false);
  });
});
