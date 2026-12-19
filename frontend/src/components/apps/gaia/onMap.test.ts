import { describe, expect, it } from "vite-plus/test";
import type { ObjectData } from "#/components/apps/lookup/types";
import { isOnMap } from "./onMap";

/** An object with the catalogs, identifiers and values the map goes by. */
function object({
  type = "star",
  ids = [],
  catalogs = [],
  hp,
  distance = true,
}: {
  type?: string | null;
  ids?: string[];
  catalogs?: string[];
  hp?: number;
  distance?: boolean;
}): ObjectData {
  return {
    object_type: type,
    identifiers: ids.map((namespace) => ({ namespace })),
    sources: catalogs.map((catalog) => ({ catalog })),
    measurements: hp === undefined ? [] : [{ quantity: "magnitude_hipparcos_hp", value: hp }],
    derived: distance ? [{ quantity: "distance", value: 100 }] : [],
  } as unknown as ObjectData;
}

describe("what the Milky Way map has", () => {
  it("has the stars Gaia measured, in the releases an octree holds", () => {
    expect(isOnMap(object({ ids: ["gaia_dr3"] }))).toBe(true);
    expect(isOnMap(object({ type: "brown_dwarf", ids: ["gaia_dr4"] }))).toBe(true);
    // 109 Her, a star system Gaia has as one source.
    expect(isOnMap(object({ type: "multiple_star", ids: ["gaia_dr3"] }))).toBe(true);
    // Luhman 16 A, which SIMBAD gives a DR2 id alone.
    expect(isOnMap(object({ type: "brown_dwarf", ids: ["gaia_dr2"] }))).toBe(false);
    expect(isOnMap(object({ type: "galaxy", ids: ["gaia_dr3"] }))).toBe(false);
  });

  it("has the sky's brightest stars, which Gaia couldn't measure", () => {
    const betelgeuse = { catalogs: ["hipparcos", "literature", "simbad"], hp: 0.4997 };
    expect(isOnMap(object(betelgeuse))).toBe(true);
    // Alnitak, which is filed as a star system.
    expect(isOnMap(object({ ...betelgeuse, type: "multiple_star" }))).toBe(true);
    // One with no distance can't be placed, and a fainter one isn't drawn from Hipparcos.
    expect(isOnMap(object({ ...betelgeuse, distance: false }))).toBe(false);
    expect(isOnMap(object({ ...betelgeuse, hp: 3.01 }))).toBe(false);
  });

  it("has the nearby stars CNS5 gives a G from Hipparcos", () => {
    expect(isOnMap(object({ catalogs: ["cns5", "hipparcos"], hp: 5.2 }))).toBe(true);
    // WISE 0855-0714 has no G at all, and the Sun no Hipparcos record.
    expect(isOnMap(object({ type: "brown_dwarf", catalogs: ["cns5", "simbad"] }))).toBe(false);
    expect(isOnMap(object({ catalogs: ["cns5", "solar-system"] }))).toBe(false);
  });
});
