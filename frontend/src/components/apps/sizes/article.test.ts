import { describe, expect, it } from "vite-plus/test";
import type { CatalogInfo, DerivedValue, Measurement } from "api/rpc";
import type { ObjectData } from "#/components/apps/lookup/types";
import { amount, bibcodeCitation, comparisonArticle, type ArticleSide } from "./article";
import { SOLAR_RADIUS_KM, type Radius } from "./radius";

const CATALOGS = [
  { id: "simbad", name: "SIMBAD" },
  { id: "jmdc", name: "JMMC Measured Stellar Diameters Catalogue (JMDC)" },
  { id: "solar-system", name: "Arcosmos Solar System compilation" },
  { id: "literature", name: "Arcosmos literature compilation" },
] as CatalogInfo[];

function measurement(
  quantity: string,
  value: number,
  unit: string,
  sigma: number | null,
  catalog = "simbad",
  bibcode?: string,
): Measurement {
  return {
    quantity,
    value,
    unit,
    uncertainty: sigma === null ? null : { kind: "symmetric", value: sigma },
    limit: null,
    source: { catalog, release: null },
    ...(bibcode && { reference: { bibcode } }),
  } as unknown as Measurement;
}

function object(fields: Partial<ObjectData>): ObjectData {
  return {
    id: crypto.randomUUID(),
    canonical_name: "Antares",
    object_type: "star",
    measurements: [],
    derived: [],
    relations: [],
    sources: [],
    ...fields,
  } as unknown as ObjectData;
}

const SUN: ArticleSide = {
  object: object({ canonical_name: "Sun", sources: [{ catalog: "cns5", record: "0" }] as never }),
  catalogs: CATALOGS,
  radius: { kind: "sun", value: 1, relativeError: 0 },
  classifications: [],
  body: "star",
};

const DIAMETER = measurement(
  "angular_diameter_limb_darkened",
  39.759,
  "mas",
  0.399,
  "jmdc",
  "2003AJ....126.2502M",
);
const PARALLAX = measurement("parallax", 5.89, "mas", 1, "simbad", "2007A&A...474..653V");

const DERIVED: DerivedValue = {
  quantity: "radius",
  value: 725.7609063926404,
  unit: "R_sun",
  uncertainty: { kind: "symmetric", value: 123.43423672838709 },
  method: "angular_diameter_and_parallax",
  inputs: [DIAMETER, PARALLAX],
};

const ANTARES: ArticleSide = {
  object: object({ measurements: [DIAMETER, PARALLAX], derived: [DERIVED] }),
  catalogs: CATALOGS,
  radius: {
    kind: "derived",
    value: DERIVED.value,
    relativeError: 123.43423672838709 / DERIVED.value,
    derived: DERIVED,
  },
  classifications: [],
  body: "star",
};

/** One of the Sun's planets, with the IAU's radii in km. */
function planet(name: string, equatorial: number, polar: number): ArticleSide {
  const eq = measurement("equatorial_radius", equatorial, "km", 0.1, "solar-system");
  const radius: Radius = {
    kind: "published",
    value: equatorial / SOLAR_RADIUS_KM,
    relativeError: 0.1 / equatorial,
    measurement: eq,
  };
  return {
    object: object({
      canonical_name: name,
      object_type: "planet",
      measurements: [eq, measurement("polar_radius", polar, "km", 0.1, "solar-system")],
    }),
    catalogs: CATALOGS,
    radius,
    classifications: [],
    body: "planet",
  };
}

describe("a comparison's article", () => {
  const article = comparisonArticle([SUN, ANTARES])!;

  it("asks the search it answers, the larger first", () => {
    expect(article.question).toBe("How big is Antares compared to the Sun?");
  });

  it("answers with the ratio and its error, the diameters, and the volume", () => {
    expect(article.answer[0]).toBe(
      "Antares is about 730 times as wide as the Sun, give or take 120.",
    );
    expect(article.answer[1]).toBe(
      "Antares is about 1.01 billion km (630 million miles) across, and the Sun 1.391 million km (864,600 miles).",
    );
    // 3 × 17% is half the volume again: the error goes with it.
    expect(article.volume).toBe(
      "By volume, about 380 million Suns, give or take 200 million, would fit inside Antares.",
    );
  });

  it("tabulates both in the order drawn, the Sun to its radius's four digits", () => {
    const diameter = article.table.find((r) => r.label === "Diameter");
    expect(diameter?.values).toEqual(["1.391 million km", "1.01 ± 0.17 billion km"]);
    const volume = article.table.find((r) => r.label === "Volume, in Suns");
    expect(volume?.values).toEqual(["1", "380 ± 200 million"]);
  });

  it("places a supergiant in the Sun's place, among the planets' orbits", () => {
    expect(article.inPlace?.question).toBe("What if Antares took the Sun's place?");
    expect(article.inPlace?.sentences[0]).toBe(
      "Put where the Sun is, Antares's surface would be about 3.38 au from its center (2.80 to 3.95 au, within its uncertainty): beyond the orbits of Mercury, Venus, Earth and Mars, about 65% of the way to the orbit of Jupiter (5.20 au).",
    );
  });

  it("says where the radius comes from, and which input makes it uncertain", () => {
    const antares = article.sources[1];
    expect(antares).toContain(
      "its angular diameter, 39.759 ± 0.399 mas, from JMDC, citing AJ 126, 2502 (2003)",
    );
    expect(antares).toContain("the angular diameter is uncertain by 1%, the parallax by 17%");
    expect(antares).toContain("Most of the radius's uncertainty comes from the parallax.");
    // A star this large: why published sizes differ.
    expect(article.sources.at(-1)).toMatch(/^The largest stars have no sharp edge/);
  });

  it("says nothing for an object beside itself", () => {
    expect(comparisonArticle([ANTARES, ANTARES])).toBeNull();
  });

  it("gives a planet's volume by its equatorial and polar radii", () => {
    const earth = planet("Earth", 6378.1, 6356.8);
    const jupiter = planet("Jupiter", 71492, 66854);
    const pair = comparisonArticle([earth, jupiter])!;
    expect(pair.question).toBe("How big is Jupiter compared to Earth?");
    // (a²c)^⅓ for each: 69,911 km and 6,371.0 km, so about 1,321, not (71,492 / 6,378.1)³.
    expect(pair.volume).toBe("By volume, about 1,320 Earths would fit inside Jupiter.");
    expect(pair.inPlace).toBeNull();
  });

  it("puts a star smaller than a tenth of an au nowhere", () => {
    const sirius: ArticleSide = {
      ...SUN,
      object: object({ canonical_name: "Sirius" }),
      radius: { kind: "published", value: 1.7, relativeError: 0.02, measurement: PARALLAX },
    };
    const pair = comparisonArticle([SUN, sirius])!;
    expect(pair.inPlace).toBeNull();
    expect(pair.volume).toBe("By volume, Sirius is about 4.9 times as large as the Sun.");
  });
});

describe("a number in words", () => {
  it("is rounded to its uncertainty, in billions or millions", () => {
    expect(amount(1.0098e9, 0.17)).toMatchObject({ text: "1.01 billion", error: "0.17 billion" });
    expect(amount(864_577.7, null, 4)).toMatchObject({ text: "864,600", error: null });
  });

  it("drops an error too small to print in the digits allowed", () => {
    expect(amount(12_756.2732, 0.0002 / 12_756, 7)).toMatchObject({
      text: "12,756.27",
      full: "12,756.27",
    });
  });
});

describe("a bibcode as a citation", () => {
  it("reads a journal, its volume and its page", () => {
    expect(bibcodeCitation("2003AJ....126.2502M")).toBe("AJ 126, 2502 (2003)");
    expect(bibcodeCitation("2014A&A...572A..17M")).toBe("A&A 572, A17 (2014)");
    expect(bibcodeCitation("2007A&A...474..653V")).toBe("A&A 474, 653 (2007)");
  });

  it("names a VizieR catalog and a preprint as such", () => {
    expect(bibcodeCitation("2020yCat.1350....0G")).toBe("VizieR catalog I/350 (2020)");
    expect(bibcodeCitation("2024arXiv240112345S")).toBe("arXiv preprint (2024)");
  });

  it("gives anything else as it is", () => {
    expect(bibcodeCitation("not a bibcode")).toBe("not a bibcode");
  });
});
