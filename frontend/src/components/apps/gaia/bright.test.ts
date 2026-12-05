import { describe, expect, it } from "vite-plus/test";
import {
  brightMapStars,
  brightSightlines,
  placeBright,
  SIGHTLINE_ARCSEC,
  SIGHTLINE_G_SLACK,
} from "./bright";
import { hideAlong } from "./field/loader";
import { FLAG_HIDDEN, RECORD_BYTES } from "./field/octree";
import { heliocentric, starColor, type Vec3 } from "./stars";
import type { BrightStar } from "./types";

/** Antares's row of GET /stars/bright, as the API gave it on 2026-12-04. */
const ANTARES = {
  object: {
    id: "c606e067-be18-43ed-a346-0d2927627a59",
    canonical_name: "Antares",
    object_type: "star",
  },
  hip: 80763,
  nearby_star: null,
  position: {
    ra: 247.35194829095929,
    dec: -26.43194598227583,
    unit: "deg",
    frame: "ICRS",
    epoch: 1991.25,
  },
  parallax: { value: 5.89, unit: "mas", uncertainty: { kind: "symmetric", value: 1 } },
  distance_from_sun: {
    value: 169.77928692699493,
    unit: "pc",
    uncertainty: { kind: "symmetric", value: 28.825006269438873 },
  },
  photometry: {
    hp_mag: { value: 0.9757, unit: "mag", uncertainty: { kind: "symmetric", value: 0.0055 } },
    b_v: { value: 1.865, unit: "mag", uncertainty: { kind: "symmetric", value: 0.014 } },
    v_i: { value: 2.9, unit: "mag", uncertainty: null },
    gaia_estimate: {
      g_mag: {
        value: 0.05862418920000001,
        unit: "mag",
        uncertainty: { kind: "symmetric", value: 0.02669683414226729 },
        from: "b_v",
      },
      bp_rp: {
        value: 2.9936537000000003,
        unit: "mag",
        uncertainty: { kind: "symmetric", value: 0.082 },
      },
      absolute_g_mag: {
        value: -6.090799336864492,
        unit: "mag",
        uncertainty: { kind: "symmetric", value: 0.3696363816975428 },
        parallax_uncertainty: { kind: "symmetric", value: 0.3686710372693139 },
      },
    },
  },
  source: { catalog: "hipparcos", release: "2026-11-30", record: "80763" },
} as BrightStar;

/** Antares's row with some of it changed. */
function antares(change: Partial<BrightStar> = {}): BrightStar {
  return { ...ANTARES, ...change };
}

describe("placing the sky's brightest stars", () => {
  it("places one at Hipparcos's parallax, drawn by the estimate of what Gaia would measure", () => {
    const star = antares();
    const l = placeBright(star);
    expect(l).toMatchObject({
      key: "hip:80763",
      label: "Antares",
      nearbyKey: null,
      placed: true,
      absG: -6.090799336864492,
      bpRp: 2.9936537000000003,
      g: 0.05862418920000001,
    });
    if (!l.placed) return;
    expect(l.position).toEqual(heliocentric(star.position, star.distance_from_sun!.value));
  });

  it("doesn't place one whose parallax is under 5 times its error, or that has no estimate", () => {
    const alnilam = placeBright(
      antares({
        parallax: { value: 1.65, unit: "mas", uncertainty: { kind: "symmetric", value: 0.45 } },
      }),
    );
    expect(alnilam).toMatchObject({
      placed: false,
      reason: "Hipparcos's parallax for it is only 3.7 times its error, too uncertain to place it",
    });
    const photometry = { ...antares().photometry, gaia_estimate: null };
    expect(placeBright(antares({ photometry }))).toMatchObject({ placed: false });
  });

  it("draws them as the map's own stars, but for those whose nearby-stars row it draws", () => {
    const vega = placeBright(
      antares({ hip: 91262, nearby_star: { catalog: "cns5", record: "4607" } }),
    );
    const antaresL = placeBright(antares());
    const origin: Vec3 = [1, 2, 3];
    const drawn = brightMapStars([vega, antaresL], new Set(), origin);
    expect(drawn.map((s) => s.key)).toEqual(["hip:91262", "hip:80763"]);
    const star = drawn[1];
    if (!antaresL.placed) throw new Error("Antares is placed");
    expect(star.position).toEqual(antaresL.position.map((v, i) => v - origin[i]));
    expect(star).toMatchObject({
      label: "Antares",
      named: true,
      point: { absG: -6.090799336864492, bpRp: 2.9936537000000003 },
      color: starColor(2.9936537000000003),
    });
    expect(brightMapStars([vega, antaresL], new Set(["cns5:4607"]), origin)).toHaveLength(1);
  });

  it("draws one with no estimated color white, by its G", () => {
    const ph = antares().photometry;
    const photometry = { ...ph, gaia_estimate: { ...ph.gaia_estimate!, bp_rp: null } };
    const [star] = brightMapStars([placeBright(antares({ photometry }))], new Set(), [0, 0, 0]);
    expect(star.point).toEqual({ absG: -6.090799336864492, bpRp: null });
    expect(star.color).toEqual(starColor(null));
  });
});

describe("leaving Gaia's copies of them out", () => {
  it("hides a field star on the sightline as bright, wherever Gaia placed it, and no other", () => {
    const star = antares();
    const [line] = brightSightlines([placeBright(star)]);
    expect(line.gMax).toBeCloseTo(0.05862418920000001 + SIGHTLINE_G_SLACK, 12);
    expect(line.radius).toBeCloseTo((SIGHTLINE_ARCSEC / 3600) * (Math.PI / 180), 15);
    expect(Math.hypot(...line.direction)).toBeCloseTo(1, 12);

    /** A field record `off` arcseconds north of the star, `d` pc away, at apparent G `g`. */
    const record = (off: number, d: number, g: number) => ({
      at: heliocentric({ ra: star.position.ra, dec: star.position.dec + off / 3600 }, d),
      absG: g + 5 - 5 * Math.log10(d),
    });
    const stars = [record(40, 120, 0.4), record(40, 120, 3), record(200, 120, 0.4)];
    const bytes = new ArrayBuffer(stars.length * RECORD_BYTES);
    const view = new DataView(bytes);
    stars.forEach(({ at, absG }, i) => {
      at.forEach((v, k) => view.setFloat32(i * RECORD_BYTES + k * 4, v, true));
      view.setFloat32(i * RECORD_BYTES + 12, absG, true);
    });
    hideAlong(bytes, [line]);
    const flags = new Uint8Array(bytes);
    expect(stars.map((_, i) => (flags[i * RECORD_BYTES + 18] & FLAG_HIDDEN) !== 0)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("draws no sightline for a star it can't place, so Gaia's copy stays", () => {
    const alnilam = antares({
      parallax: { value: 1.65, unit: "mas", uncertainty: { kind: "symmetric", value: 0.45 } },
    });
    expect(brightSightlines([placeBright(alnilam)])).toEqual([]);
  });
});
