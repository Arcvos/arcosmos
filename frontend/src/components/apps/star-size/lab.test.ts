import { describe, expect, it } from "vite-plus/test";
import type { Drawn } from "#/components/apps/sizes/outcome";
import {
  kmAcross,
  kmWide,
  looksTimesAsWide,
  masFromThere,
  parseLabSearch,
  percentError,
  quarterKm,
  rangeOf,
  situationOf,
  sunMasFromThere,
  timesAsFar,
  timesAsWide,
} from "./lab";
import type { StarMeasures } from "./model";
import { ROWS, STARS } from "./rows";
import { shownSituation } from "./testSituation";

const SHOWN = shownSituation();

describe("parseLabSearch", () => {
  it("reads a step's row, what it shows, and what it shows once answered", () => {
    expect(parseLabSearch({ row: "alike", show: "distances", after: "same" })).toEqual({
      row: "alike",
      show: "distances",
      after: "same",
    });
    expect(parseLabSearch({ row: "betelgeuse", show: "range" })).toEqual({
      row: "betelgeuse",
      show: "range",
    });
  });

  it("opens on the first row as from Earth where the address says nothing it knows", () => {
    expect(parseLabSearch({})).toEqual({ row: "four", show: "widths" });
    expect(parseLabSearch({ row: "toString", show: 4, after: "away" })).toEqual({
      row: "four",
      show: "widths",
    });
  });
});

describe("the rows", () => {
  it("name stars the instrument has", () => {
    for (const { stars } of Object.values(ROWS)) {
      for (const name of stars) expect(STARS).toContain(name);
    }
  });
});

describe("situationOf", () => {
  /** A width as JMDC gives one, by the Moon's edge. */
  const byTheMoon = (value: number, bibcode: string) => ({
    quantity: "angular_diameter_limb_darkened",
    value,
    unit: "mas",
    uncertainty: { kind: "symmetric", value: 0.3 },
    basis: "lunar occultation, 550nm",
    reference: { bibcode },
    source: { catalog: "jmdc", release: null },
  });
  const star = (query: string, relativeError: number | null = 0.1) => ({
    query,
    drawn: {
      object: {
        canonical_name: `The ${query}`,
        position: { ra: 68.98, dec: 16.51 },
        measurements:
          query === "Aldebaran"
            ? [byTheMoon(19.9, "1980AJ.....85.1262E"), byTheMoon(20.45, "1984AJ.....89..424W")]
            : [],
      },
      radius: { value: 50, relativeError },
    } as unknown as Drawn,
    measures: { mas: 20, masError: 0.2, ly: 60, lyError: null } as StarMeasures,
  });

  it("gives each star's values by the name it was asked for by", () => {
    const situation = situationOf(STARS.map((name) => star(name)));
    expect(situation?.stars.Rigel).toEqual({
      name: "The Rigel",
      mas: { value: 20, error: 0.2 },
      ly: { value: 60, error: null },
      suns: { value: 50, error: 5 },
    });
  });

  it("gives a size no error where it has none", () => {
    const situation = situationOf(STARS.map((name) => star(name, null)));
    expect(situation?.stars.Rigel.suns.error).toBeNull();
  });

  it("is null while a star is missing", () => {
    expect(situationOf(STARS.slice(1).map((name) => star(name)))).toBeNull();
  });

  it("plays the Moon's most precise width, the newer of two as precise", () => {
    const situation = situationOf(STARS.map((name) => star(name)));
    expect(situation?.moon.measured).toMatchObject({ mas: 20.45, year: 1984 });
    expect(situation?.moon.fade).toBeCloseTo(37.25, 2);
    expect(situation?.ecliptic.Aldebaran).toBeCloseTo(-5.47, 1);
  });

  it("is null without a width by the Moon's edge", () => {
    const stars = STARS.map((name) => star(name));
    const aldebaran = stars[STARS.indexOf("Aldebaran")];
    (aldebaran.drawn.object as { measurements: unknown[] }).measurements = [];
    expect(situationOf(stars)).toBeNull();
  });
});

describe("what a question works out", () => {
  it("compares two stars by the angle and the distance alike", () => {
    expect(timesAsWide(SHOWN, "Aldebaran", "Arcturus")).toBeCloseTo(1.783, 3);
    expect(timesAsWide(SHOWN, "Rigel", "Sirius")).toBeCloseTo(43.6, 1);
    // The true ratio is the ratio of what they look like times the ratio of their distances.
    const worked =
      timesAsFar(SHOWN, "Rigel", "Sirius") * looksTimesAsWide(SHOWN, "Rigel", "Sirius");
    expect(worked).toBeCloseTo(timesAsWide(SHOWN, "Rigel", "Sirius"), 1);
  });

  it("puts a star and the Sun at the same distance", () => {
    const ratio = masFromThere(SHOWN, "Rigel") / sunMasFromThere(SHOWN);
    expect(sunMasFromThere(SHOWN)).toBeCloseTo(0.3034, 3);
    expect(ratio / SHOWN.stars.Rigel.suns.value).toBeCloseTo(1, 3);
  });

  it("gives an error as a share, and the sizes it allows", () => {
    const { mas, ly } = SHOWN.stars.Betelgeuse;
    expect(percentError(mas)).toBeCloseTo(0.141, 3);
    expect(percentError(ly)).toBeCloseTo(6.9, 1);
    expect(percentError({ value: 3, error: null })).toBeNaN();
    const [least, most] = rangeOf(SHOWN.stars.Betelgeuse);
    expect(least).toBeCloseTo(733.4, 1);
    expect(most).toBeCloseTo(842, 1);
  });

  it("gives widths in kilometers, the same from the size as from the angle", () => {
    const { mas, ly } = SHOWN.stars.Betelgeuse;
    expect(kmWide(SHOWN, "Betelgeuse") / 1e9).toBeCloseTo(1.096, 2);
    expect(kmAcross(mas.value, ly.value) / kmWide(SHOWN, "Betelgeuse")).toBeCloseTo(1, 3);
  });

  it("holds a quarter up against a star", () => {
    expect(quarterKm(SHOWN, "Aldebaran")).toBeCloseTo(243.2, 0);
  });
});
