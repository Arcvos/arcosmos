import { describe, expect, it } from "vite-plus/test";
import type { Measurement } from "api/rpc";
import { estimateNote, estimateValue } from "#/components/apps/gaia/starInfo";
import type { Classification, ObjectData } from "#/components/apps/lookup/types";
import { estimateOf, likelyKind, placeOf, portraitWithEstimate, type Place } from "./estimate";

const at = (absG: number, bpRp: number, pc: number): Place => ({ absG, bpRp, pc });
const dust = (ag: number, ebpminrp: number) => ({ ag, ebpminrp });

// Gaia DR4's own values, with absolute G at its corrected parallax, beside the star's
// published spectral type.
describe("likelyKind", () => {
  it("names stars near the Sun by their values as measured", () => {
    expect(likelyKind(at(13.45, 3.81, 1.3), dust(0.0005, 0.0003))).toBe("red dwarf"); // Proxima, M5.5 V
    expect(likelyKind(at(4.6, 0.792, 14.1), dust(0, 0))).toBe("yellow dwarf"); // 18 Sco, G2 Va
    expect(likelyKind(at(14.14, 0.604, 4.3), null)).toBe("white dwarf"); // van Maanen's, DZ7.5
    // 61 Cyg A, K5 V: GSP-Phot puts two magnitudes of dust before a star 3.5 pc away.
    expect(likelyKind(at(7.08, 1.446, 3.5), dust(1.9135, 0.9982))).toBe("orange dwarf");
  });

  it("takes the dust off farther ones", () => {
    expect(likelyKind(at(-2.16, 1.629, 859), dust(0.1196, 0.0593))).toBe("red giant"); // HD 210716, K5
    expect(likelyKind(at(0.77, 1.221, 323), dust(0.1143, 0.0562))).toBe("red giant"); // HD 89437, K III
    expect(likelyKind(at(10.73, 2.705, 302), dust(0.5927, 0.3558))).toBe("red dwarf"); // M V
    expect(likelyKind(at(5.07, 0.915, 856), dust(0.1569, 0.0781))).toBe("yellow dwarf"); // in M 67, G V
    expect(likelyKind(at(3.31, 0.692, 576), dust(0.0783, 0.0394))).toBe("F-type star"); // TYC 3125-97-1, F V
    expect(likelyKind(at(0.11, 0.128, 857), dust(0.3403, 0.1712))).toBe("hot blue star"); // HD 74844, B V
    // HD 150586, A V, reddened to the color of an orange star.
    expect(likelyKind(at(3.52, 0.987, 176), dust(1.4477, 0.7391))).toBe("A-type star");
  });

  it("says nothing where the place could mean several kinds", () => {
    // A far star without its dust known: it may be a hotter star, reddened.
    expect(likelyKind(at(0.77, 1.221, 323), null)).toBeNull();
    // A supergiant, or as bright as one.
    expect(likelyKind(at(-5.5, 1.8, 1500), dust(0.3, 0.15))).toBeNull();
    // Between the dwarfs and the giants.
    expect(likelyKind(at(3.2, 1.05, 60), null)).toBeNull();
    // Well under the main sequence, above the white dwarfs.
    expect(likelyKind(at(9, 0.9, 60), null)).toBeNull();
    // Kapteyn's Star, a subdwarf: short of metals, it is fainter than a dwarf of its color.
    expect(likelyKind(at(10.12, 2.023, 3.9), dust(0, 0))).toBeNull();
    // Gaia DR3 6385055135655898496: blue, but five magnitudes fainter than a white dwarf is.
    expect(likelyKind(at(16.8, -0.33, 60), null)).toBeNull();
    // TRAPPIST-1, M8 V, as faint as a brown dwarf.
    expect(likelyKind(at(15.15, 4.915, 12.5), null)).toBeNull();
  });
});

interface Dr4 {
  g: number;
  bp: number;
  rp: number;
  parallax?: [value: number, error: number, zeroPoint: number];
  distance?: number;
  dust?: [ag: number, ebpminrp: number];
  /** The API's own distance, from any catalog. */
  derived?: number;
  /** The columns ESA flags it by. */
  flags?: ("unreliable_astrometry" | "unreliable_g_photometry")[];
}

/** A star with a source's values, as the API lists them for Gaia DR4. */
function star(
  { g, bp, rp, parallax, distance, dust, derived, flags = [] }: Dr4,
  more: Measurement[] = [],
  catalog = "gaia-dr4",
) {
  const m = (quantity: string, value: number | undefined, error?: number, note?: string) =>
    value === undefined
      ? []
      : [
          {
            quantity,
            value,
            uncertainty: error === undefined ? null : { kind: "symmetric", value: error },
            note,
            source: { catalog },
          },
        ];
  const flagged = (column: (typeof flags)[number]) =>
    flags.includes(column) ? `ESA flags it (${column}).` : undefined;
  return {
    object_type: "star",
    sources: [],
    derived: derived === undefined ? [] : [{ quantity: "distance", value: derived, unit: "pc" }],
    measurements: [
      ...m("parallax", parallax?.[0], parallax?.[1], flagged("unreliable_astrometry")),
      ...m("parallax_zero_point", parallax?.[2]),
      ...m("magnitude_gaia_g", g, undefined, flagged("unreliable_g_photometry")),
      ...m("magnitude_gaia_bp", bp),
      ...m("magnitude_gaia_rp", rp),
      ...m("distance_estimated", distance),
      ...m("extinction_gaia_g_estimated", dust?.[0]),
      ...m("reddening_gaia_bp_rp_estimated", dust?.[1]),
      ...more,
    ],
  } as unknown as Pick<ObjectData, "object_type" | "measurements" | "derived" | "sources">;
}

// HD 210716, a K5 giant 859 pc away.
const GIANT: Dr4 = {
  g: 7.506701,
  bp: 8.2646475,
  rp: 6.6358943,
  parallax: [1.1111626235689942, 0.011835271, -0.05307751018115983],
  distance: 851.0396,
  dust: [0.1196, 0.0593],
};
// 61 Cyg A, 3.5 pc away, with the dust GSP-Phot puts before it.
const NEAR: Dr4 = {
  g: 4.797495,
  bp: 5.458623,
  rp: 4.0128636,
  parallax: [285.981397106371, 0.028110253, -0.052318907899534785],
  dust: [1.9135, 0.9982],
};
// GD 71, a white dwarf.
const WHITE: Dr4 = {
  g: 13.019239,
  bp: 12.870392,
  rp: 13.313477,
  parallax: [19.482590148827825, 0.014886326, -0.05893229820554456],
};
// HD 127170 B, whose BP and RP are mostly the light of the star beside it.
const OUTSHONE: Dr4 = {
  g: 17.019325,
  bp: 14.540448,
  rp: 14.224992,
  parallax: [15.29728885514193, 0.20878932, -0.0480397183086882],
  distance: 64.3431,
  dust: [0.0003, 0.0002],
  flags: ["unreliable_astrometry"],
};

const type = (otype: string, path: string[]): Classification =>
  ({ otype, main: true, definition: { path } }) as never;
const name = (catalog: string) => catalog;
const drawn = (object: ReturnType<typeof star>, types = [type("*", ["*"])]) =>
  portraitWithEstimate(object, types, name);

describe("placeOf", () => {
  it("is by the parallax less ESA's zero-point", () => {
    expect(placeOf(star(GIANT))).toMatchObject({ from: "Gaia DR4" });
    expect(placeOf(star(GIANT))?.pc).toBeCloseTo(858.93, 1);
    expect(placeOf(star(GIANT))?.absG).toBeCloseTo(-2.163, 3);
    expect(placeOf(star(GIANT))?.bpRp).toBeCloseTo(1.629, 3);
  });

  it("is by GSP-Phot's distance where the parallax can't place it", () => {
    expect(placeOf(star({ ...GIANT, parallax: [1.1, 0.3, 0] }))?.pc).toBe(851.0396);
    expect(placeOf(star({ ...GIANT, flags: ["unreliable_astrometry"] }))?.pc).toBe(851.0396);
    expect(placeOf(star({ ...GIANT, parallax: [1.1, 0.3, 0], distance: undefined }))).toBeNull();
  });

  it("is by the API's distance where DR4 gives none", () => {
    // 40 Eri B, a white dwarf DR4 gives no parallax.
    const eridani = { g: 9.56057, bp: 9.494691, rp: 9.672501, derived: 5.007734445851618 };
    expect(placeOf(star(eridani))?.absG).toBeCloseTo(11.06, 2);
    expect(drawn(star(eridani)).estimate?.kind).toBe("white dwarf");
  });

  it("is none where its brightness or color can't be trusted", () => {
    expect(placeOf(star({ ...GIANT, flags: ["unreliable_g_photometry"] }))).toBeNull();
    expect(placeOf(star(OUTSHONE))).toBeNull();
  });

  it("falls back to another catalog's values, all from one", () => {
    expect(placeOf(star(NEAR, [], "cns5"))).toMatchObject({ from: "CNS5" });
    expect(placeOf(star(NEAR, [], "gcns"))).toBeNull();
  });
});

describe("estimateOf", () => {
  const estimate = (values: Dr4) => drawn(star(values)).estimate;

  it("estimates a star nothing published says more of, and says what from", () => {
    expect(estimate(GIANT)?.kind).toBe("red giant");
    expect(estimate(GIANT)?.source).toBe(
      "Arcosmos's estimate, from its absolute G (−2.16) and BP − RP (1.63) in Gaia DR4, less the dust GSP-Phot estimates in front of it (0.12 and 0.06 mag). Neither SIMBAD nor the NASA Exoplanet Archive lists a spectral type for it.",
    );
  });

  it("says it's an estimate in the Gaia card's notes and among its values", () => {
    expect(estimateNote(estimate(GIANT)!).title).toBe("Its type is an estimate");
    expect(estimateNote(estimate(GIANT)!).text).toContain("“Red giant” is Arcosmos's own reading");
    expect(estimateValue(estimate(GIANT)!)).toMatchObject({
      label: "Type (estimate)",
      value: "Likely red giant",
    });
  });

  it("leaves a published type alone", () => {
    const spectral = {
      quantity: "spectral_type",
      value: "K5",
      source: { catalog: "simbad" },
    } as unknown as Measurement;
    const typed = drawn(star(GIANT, [spectral]));
    expect(typed.estimate).toBeNull();
    expect(typed.portrait).toMatchObject({ typed: true, title: "A K-type star" });
    // Nothing drawn as a star: a galaxy.
    expect(estimateOf(star(GIANT), [], null)).toBeNull();
  });

  it("says what its portrait is drawn at", () => {
    // The dust counted, so GSP-Phot's temperature does too.
    expect(estimate(GIANT)).toMatchObject({
      title: "Likely a red giant",
      size: "giant",
      color: null,
    });
    // 61 Cyg A, behind two magnitudes of GSP-Phot's dust, goes by its own color.
    expect(estimate(NEAR)).toMatchObject({ title: "Likely an orange dwarf", size: "dwarf" });
    expect(estimate(NEAR)?.color?.kelvin).toBeGreaterThan(4000);
    expect(estimate(NEAR)?.color?.kelvin).toBeLessThan(5000);
    // So does a white dwarf at any distance, which GSP-Phot has no models of.
    expect(estimate(WHITE)).toMatchObject({ kind: "white dwarf", size: "white_dwarf" });
    expect(estimate(WHITE)?.color?.kelvin).toBeGreaterThan(10000);
    // An F star may be a dwarf or a giant, so no size is claimed for it: TYC 3125-97-1.
    const f = { ...GIANT, g: 12.11, bp: 12.37, rp: 11.68, parallax: [1.736, 0.01, 0] } as Dr4;
    expect(estimate({ ...f, dust: [0.0783, 0.0394] })).toMatchObject({
      kind: "F-type star",
      size: null,
    });
  });

  it("needs its dust where it's far", () => {
    expect(estimate({ ...GIANT, dust: undefined })).toBeNull();
    expect(estimate({ ...NEAR, dust: undefined })?.kind).toBe("orange dwarf");
  });

  it("stays out where SIMBAD's types say the rules don't hold", () => {
    // A T Tauri star, still shrinking, lies where giants do; a Cepheid passes through.
    expect(drawn(star(GIANT), [type("TT*", ["*", "Y*O", "TT*"])]).estimate).toBeNull();
    expect(drawn(star(GIANT), [type("cC*", ["*", "Ev*", "Ce*", "cC*"])]).estimate).toBeNull();
    // A variable or a spectroscopic binary says nothing against it.
    expect(drawn(star(GIANT), [type("SB*", ["*", "**", "SB*"])]).estimate?.kind).toBe("red giant");
  });
});

describe("portraitWithEstimate", () => {
  it("draws an untyped star by the estimate, and says so", () => {
    const { portrait } = drawn(star(GIANT));
    expect(portrait).toMatchObject({ title: "Likely a red giant", typed: false });
    expect(portrait?.basis).toContainEqual({
      label: "type",
      value: "red giant",
      catalog: "Arcosmos's estimate",
    });
  });

  it("draws one it can't estimate as before", () => {
    const { portrait, estimate } = drawn(star(OUTSHONE));
    expect(estimate).toBeNull();
    expect(portrait?.title).toBe("A star");
  });
});
