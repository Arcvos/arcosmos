import { describe, expect, it } from "vite-plus/test";
import { heliocentric } from "#/components/apps/nearby/space";
import type { FieldSample } from "./octree";
import { placeInField, type RecordColumn } from "./place";

const DR4: FieldSample = {
  release: "Gaia DR4",
  maxDistancePc: 20_000,
  minParallaxOverError: 5,
  modelDistances: true,
};
const DR3: FieldSample = {
  release: "Gaia DR3",
  maxDistancePc: 1000,
  minParallaxOverError: 5,
  modelDistances: false,
};

/** A record's columns, as GET /catalogs/{id}/records/{key} lists them. */
function record(values: Record<string, RecordColumn["value"]>): RecordColumn[] {
  return Object.entries({ source_id: "1", ra: 120, dec: -30, phot_g_mean_mag: 10, ...values }).map(
    ([name, value]) => ({ name, value }),
  );
}

describe("placing a Gaia DR4 source as the octree did", () => {
  it("places it at 1000 / its corrected parallax when that is at least 5 times its error", () => {
    const place = placeInField(
      record({ parallax: 2.03, tentative_parallax_bias: 0.03, parallax_error: 0.1 }),
      DR4,
    );
    expect(place).toMatchObject({ placed: true, byModel: false });
    if (!place.placed) return;
    expect(place.distancePc).toBeCloseTo(500, 9);
    expect(place.position).toEqual(heliocentric({ ra: 120, dec: -30 }, place.distancePc));
    expect(place.absG).toBeCloseTo(10 + 5 - 5 * Math.log10(500), 9);
  });

  it("places it by GSP-Phot's distance when the parallax falls short or is flagged", () => {
    const short = { parallax: 0.3, tentative_parallax_bias: 0, parallax_error: 0.1 };
    expect(placeInField(record({ ...short, distance_gspphot: 4000 }), DR4)).toMatchObject({
      placed: true,
      byModel: true,
      distancePc: 4000,
    });
    const flagged = {
      parallax: 2,
      tentative_parallax_bias: 0,
      parallax_error: 0.01,
      unreliable_astrometry: true,
      distance_gspphot: 480,
    };
    expect(placeInField(record(flagged), DR4)).toMatchObject({ byModel: true, distancePc: 480 });
  });

  it("doesn't place it where neither can", () => {
    const short = { parallax: 0.3, tentative_parallax_bias: 0, parallax_error: 0.1 };
    const none = placeInField(record({ ...short, distance_gspphot: null }), DR4);
    expect(none).toEqual({
      placed: false,
      reason: "its parallax is under 5 times its error, and GSP-Phot gives it no distance",
    });
    const quasar = placeInField(
      record({ ...short, distance_gspphot: 900, classprob_dsc_combmod_quasar: 0.9 }),
      DR4,
    );
    expect(quasar).toMatchObject({ placed: false });
    const noParallax = placeInField(record({ parallax: null, distance_gspphot: null }), DR4);
    expect(noParallax).toMatchObject({ placed: false });
    if (!noParallax.placed) expect(noParallax.reason).toMatch(/^Gaia DR4 measured no parallax/);
  });

  it("leaves out what lies beyond the octree's reach, a good parallax not falling back", () => {
    const far = { parallax: 0.04, tentative_parallax_bias: 0, parallax_error: 0.005 };
    const place = placeInField(record({ ...far, distance_gspphot: 9000 }), DR4);
    expect(place).toMatchObject({ placed: false });
    if (!place.placed) expect(place.reason).toMatch(/^Its parallax puts it 25,000 pc/);
    const model = { parallax: 0.01, tentative_parallax_bias: 0, parallax_error: 0.1 };
    expect(placeInField(record({ ...model, distance_gspphot: 30_000 }), DR4)).toMatchObject({
      placed: false,
    });
  });

  it("gives no absolute G without a G", () => {
    const place = placeInField(
      record({
        parallax: 2,
        tentative_parallax_bias: 0,
        parallax_error: 0.1,
        phot_g_mean_mag: null,
      }),
      DR4,
    );
    expect(place).toMatchObject({ placed: true, absG: null });
  });
});

describe("placing a Gaia DR3 source as the octree did", () => {
  it("places it at 1000 / parallax, uncorrected, within the octree's reach", () => {
    const place = placeInField(
      record({ parallax: 4, parallax_error: 0.1, tentative_parallax_bias: 1 }),
      DR3,
    );
    expect(place).toMatchObject({ placed: true, byModel: false, distancePc: 250 });
    expect(placeInField(record({ parallax: 0.5, parallax_error: 0.01 }), DR3)).toMatchObject({
      placed: false,
    });
    expect(
      placeInField(record({ parallax: 4, parallax_error: 1, distance_gspphot: 250 }), DR3),
    ).toMatchObject({ placed: false });
  });
});
