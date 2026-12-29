import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import type { CatalogInfo, Measurement } from "api/rpc";
import type { Portrait } from "#/components/apps/portrait/portrait";
import { assumedDistancePc } from "#/components/apps/sizes/radius";
import { distanceOf, summaryDescription, summaryOf } from "./summary";
import type { Classification, ObjectData } from "./types";

const CATALOGS = [
  { id: "simbad", name: "SIMBAD" },
  { id: "nasa-exoplanet-archive", name: "NASA Exoplanet Archive" },
  { id: "literature", name: "Arcosmos literature compilation" },
] as CatalogInfo[];

function measurement(
  quantity: string,
  value: number,
  unit: string,
  sigma: number | null,
  catalog = "simbad",
): Measurement {
  return {
    quantity,
    value,
    unit,
    uncertainty: sigma === null ? null : { kind: "symmetric", value: sigma },
    limit: null,
    source: { catalog, release: null },
  } as unknown as Measurement;
}

function object(fields: Partial<ObjectData>): ObjectData {
  return {
    id: "0b9a2c1e-6f1d-4a5b-9c3d-2e1f0a9b8c7d",
    canonical_name: "Betelgeuse",
    object_type: "star",
    measurements: [],
    derived: [],
    relations: [],
    sources: [],
    ...fields,
  } as unknown as ObjectData;
}

/** The API's derived distance from the Sun, from one measurement. */
function placedBy(m: Measurement): ObjectData["derived"] {
  return [{ quantity: "distance", inputs: [m] }] as unknown as ObjectData["derived"];
}

/** An object with one measurement, its distance derived from it. */
function at(m: Measurement, fields: Partial<ObjectData> = {}): ObjectData {
  return object({ measurements: [m], derived: placedBy(m), ...fields });
}

const SUPERGIANT: Portrait = {
  kind: "stars",
  stars: [],
  title: "A red supergiant",
  basis: [],
  typed: true,
};

describe("an estimated type", () => {
  it("is named as one, right after it's given", () => {
    const star = at(measurement("parallax", 3.259, "mas", 0.0319), { canonical_name: "V338 Peg" });
    const portrait: Portrait = { ...SUPERGIANT, title: "Likely a red giant", typed: false };
    const input = { object: star, catalogs: CATALOGS, portrait, classifications: [], sun: false };
    const estimate = { kind: "red giant", title: "", size: null, color: null, source: "" };
    expect(summaryOf({ ...input, estimate })).toEqual([
      "V338 Peg is likely a red giant 1,000.8 ± 9.8 light-years from the Sun, by SIMBAD's parallax of 3.259 ± 0.0319 mas.",
      "The type is Arcosmos's estimate, from its color and brightness.",
    ]);
    expect(summaryOf({ ...input, portrait: SUPERGIANT })).toHaveLength(1);
  });
});

describe("a white dwarf's radius", () => {
  const model = {
    ...measurement("radius_estimated", 0.1546, "R_sun", null, "gaia-dr4"),
    basis: "FLAME",
  } as Measurement;
  const summary = (title: string, size: string) =>
    summaryOf({
      object: object({ canonical_name: "Sirius B", measurements: [model] }),
      catalogs: CATALOGS,
      portrait: { ...SUPERGIANT, title, stars: [{ size }] } as never,
      classifications: [],
      sun: false,
    });

  it("is never Gaia DR4's model radius, as another star's can be", () => {
    expect(summary("A white dwarf", "white_dwarf")).toEqual(["Sirius B is a white dwarf."]);
    expect(summary("A red dwarf", "dwarf")[1]).toMatch(/^Gaia DR4's model puts its radius at/);
  });
});

describe("an object's distance", () => {
  it("is its parallax turned into light-years, rounded to its uncertainty", () => {
    const betelgeuse = at(measurement("parallax", 6.55, "mas", 0.83));
    expect(distanceOf(betelgeuse, CATALOGS)).toEqual({
      text: "498 ± 63 light-years",
      source: "SIMBAD's parallax of 6.55 ± 0.83 mas",
    });
  });

  it("is the one the API derived, whatever else is measured", () => {
    const distance = measurement("distance", 1.17, "kpc", 0.08, "literature");
    const star = object({
      measurements: [measurement("parallax", 6.55, "mas", 0.83), distance],
      derived: placedBy(distance),
    });
    expect(distanceOf(star, CATALOGS)?.source).toBe(
      "the Arcosmos literature compilation's distance of 1.17 ± 0.08 kpc",
    );
  });

  it("is none where the API derived none", () => {
    const weak = object({ measurements: [measurement("parallax", 0.12, "mas", 0.26)] });
    expect(distanceOf(weak, CATALOGS)).toBeNull();
  });
});

describe("an object's summary", () => {
  it("says what kind of star it is and how far away", () => {
    const betelgeuse = at(measurement("parallax", 6.55, "mas", 0.83));
    const [first] = summaryOf({
      object: betelgeuse,
      catalogs: CATALOGS,
      portrait: SUPERGIANT,
      classifications: [],
      sun: false,
    });
    expect(first).toBe(
      "Betelgeuse is a red supergiant 498 ± 63 light-years from the Sun, by SIMBAD's parallax of 6.55 ± 0.83 mas.",
    );
  });

  it("names both stars of a pair", () => {
    const pair: Portrait = {
      ...SUPERGIANT,
      title: "A pair: an A-type main-sequence star and a white dwarf",
    };
    const [first] = summaryOf({
      object: object({ canonical_name: "Sirius" }),
      catalogs: CATALOGS,
      portrait: pair,
      classifications: [],
      sun: false,
    });
    expect(first).toBe(
      "Sirius is a pair of stars (an A-type main-sequence star and a white dwarf).",
    );
  });

  it("gives a planet its star, and its radius as the archive lists it", () => {
    const planet = object({
      canonical_name: "TRAPPIST-1 e",
      object_type: "planet",
      relations: [
        { relation: "orbits", object: { canonical_name: "TRAPPIST-1" } },
      ] as unknown as ObjectData["relations"],
      measurements: [measurement("radius", 0.92, "R_earth", 0.013, "nasa-exoplanet-archive")],
    });
    expect(
      summaryOf({
        object: planet,
        catalogs: CATALOGS,
        portrait: null,
        classifications: [],
        sun: false,
      }),
    ).toEqual([
      "TRAPPIST-1 e is a planet orbiting TRAPPIST-1.",
      "Its radius is 0.92 ± 0.013 times Earth's, as the NASA Exoplanet Archive lists it.",
    ]);
  });

  it("says the Sun's planets orbit the Sun", () => {
    const mars = object({
      canonical_name: "Mars",
      object_type: "planet",
      relations: [
        { relation: "orbits", object: { canonical_name: "Sun" } },
      ] as unknown as ObjectData["relations"],
    });
    expect(
      summaryOf({
        object: mars,
        catalogs: CATALOGS,
        portrait: null,
        classifications: [],
        sun: false,
      }),
    ).toEqual(["Mars is a planet orbiting the Sun."]);
  });

  it("gives anything else its type, then SIMBAD's in a sentence's words", () => {
    const nebula = object({ canonical_name: "Ori Nebula", object_type: "nebula" });
    const hii = {
      otype: "HII",
      main: true,
      definition: { description: "HII Region", candidate: false },
    } as unknown as Classification;
    expect(
      summaryOf({
        object: nebula,
        catalogs: CATALOGS,
        portrait: null,
        classifications: [hii],
        sun: false,
      }),
    ).toEqual(["Ori Nebula is a nebula.", "SIMBAD classifies it as an HII region (HII)."]);
  });

  it.each([
    ["Sy2", "Seyfert 2 Galaxy", "a Seyfert 2 galaxy"],
    ["BLL", "BL Lac", "a BL Lac"],
    ["HH", "Herbig-Haro Object", "a Herbig-Haro object"],
    ["LIN", "LINER-type Active Galaxy Nucleus", "a LINER-type active galaxy nucleus"],
    ["SNR", "SuperNova Remnant", "a supernova remnant"],
    ["AGN", "Active Galaxy Nucleus", "an active galaxy nucleus"],
  ])("writes SIMBAD's %s as prose", (otype, description, words) => {
    const summary = summaryOf({
      object: object({ canonical_name: "M 51", object_type: "galaxy" }),
      catalogs: CATALOGS,
      portrait: null,
      classifications: [
        { otype, main: true, definition: { description, candidate: false } },
      ] as unknown as Classification[],
      sun: false,
    });
    expect(summary[1]).toBe(`SIMBAD classifies it as ${words} (${otype}).`);
  });
});

describe("a summary as a page's description", () => {
  it("keeps whole sentences up to the length", () => {
    expect(summaryDescription(["One two.", "Three four.", "Five six."], 20)).toBe(
      "One two. Three four.",
    );
    expect(summaryDescription([])).toBeNull();
  });
});

describe("a published radius's own distance", () => {
  const MU_CEP = "Assumes d = 641 +148/-144 pc: Perrin et al.'s comparison with Betelgeuse.";
  const published = (note: string | null) => ({
    ...measurement("radius", 972, "R_sun", 228, "literature"),
    ...(note === null ? {} : { note }),
  });
  /** The summary of a star shown at 1,375 pc, with a radius of that note. */
  const summary = (note: string | null) => {
    const shown = measurement("parallax", 0.7272, "mas", 0.0806, "simbad");
    const derived = [{ quantity: "distance", value: 1375, unit: "pc", inputs: [shown] }];
    return summaryOf({
      object: object({
        measurements: [shown, published(note)],
        derived: derived as unknown as ObjectData["derived"],
      }),
      catalogs: CATALOGS,
      portrait: SUPERGIANT,
      classifications: [],
      sun: false,
    }).join(" ");
  };

  it("is said where the star is shown at another", () => {
    expect(summary(MU_CEP)).toContain(
      "That radius assumes a distance of about 641 pc (2,090 light-years), not the one this page gives, so the two don't belong together.",
    );
  });

  it("isn't where the two agree, or the note names none", () => {
    for (const note of ["Assumes d = 1.3 kpc.", "Table 4.", null]) {
      expect(summary(note)).not.toContain("don't belong together");
    }
  });

  it("is read from every radius's note in the compilation that names one", () => {
    const file = new URL("../../../../../ingest/curated/literature.toml", import.meta.url);
    const values = readFileSync(file, "utf8").split("[[star.values]]");
    const notes = values
      .filter((v) => /quantity = "radius"/.test(v))
      .map((v) => /^ *note = "(.*)"$/m.exec(v)?.[1] ?? "")
      .filter((note) => note.includes("Assumes"));
    expect(notes.length).toBeGreaterThan(40);
    const unread = notes.filter((note) => assumedDistancePc({ note }) === null);
    // One gives a distance modulus alone.
    expect(unread).toEqual([expect.stringContaining("Assumes (m-M)0 = 11.0.")]);
    expect(assumedDistancePc({ note: MU_CEP })).toBe(641);
    expect(
      assumedDistancePc({ note: "Assumes a parallax of 10.55 ± 0.56 mas, whose…" }),
    ).toBeCloseTo(94.79, 2);
    expect(assumedDistancePc({ note: "Assumes Cep OB2-A at (m-M)0 = 9.7, about 871 pc." })).toBe(
      871,
    );
    expect(assumedDistancePc({ note: "Assumes Asaki et al. 2010's parallax, 1,470 pc." })).toBe(
      1470,
    );
  });
});
