import { describe, expect, it } from "vite-plus/test";
import { LANDMARKS, ownLandmarks } from "./landmarks";
import type { MapStar } from "./stars";

function star(key: string, label: string, named = true): MapStar {
  return {
    key,
    position: [0, 0, 0],
    color: [255, 255, 255],
    size: 3,
    hollow: false,
    host: false,
    uncertain: false,
    label,
    named,
    popular: false,
  };
}

describe("ownLandmarks", () => {
  it("finds the map's own stars by name, and leaves the rest for the field", () => {
    const stars = [
      star("cns5:1676", "Sirius"),
      star("hip:24436", "Rigel"),
      star("cns5:1", "Sun"),
      star("gcns:9", "Gaia DR3 123"),
    ];
    const { found, missing } = ownLandmarks(stars, ["Sun", "Sirius", "Rigel", "Garnet Star"]);
    expect(found.map((s) => s.key)).toEqual(["cns5:1", "cns5:1676", "hip:24436"]);
    expect(missing).toEqual(["Garnet Star"]);
  });

  it("matches names whatever their case, each star once", () => {
    const stars = [star("a", "Vega"), star("b", "Vega")];
    const { found } = ownLandmarks(stars, ["vega"]);
    expect(found.map((s) => s.key)).toEqual(["a"]);
  });

  it("takes only a star with an object, whose label is its name, not a designation", () => {
    const { found, missing } = ownLandmarks([star("hip:1", "Vega", false)], ["Vega"]);
    expect(found).toEqual([]);
    expect(missing).toEqual(["Vega"]);
  });

  it("names a handful, each once", () => {
    expect(LANDMARKS.length).toBeLessThanOrEqual(16);
    expect(new Set(LANDMARKS.map((n) => n.toLowerCase())).size).toBe(LANDMARKS.length);
  });
});
