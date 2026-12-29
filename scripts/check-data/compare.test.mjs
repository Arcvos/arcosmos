// node --test scripts/check-data/compare.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  checkDerived,
  checkExpected,
  checkIdentity,
  checkValue,
  recompute,
  separation,
  sigma,
} from "./compare.mjs";

const symmetric = (value) => ({ kind: "symmetric", value });
const measured = (quantity, value, unit, uncertainty = null, catalog = "simbad") => ({
  quantity,
  value,
  unit,
  uncertainty,
  source: { catalog },
});
const object = (measurements, derived = [], more = {}) => ({
  object_type: "star",
  identifiers: [{ identifier: "GJ  551" }, { identifier: "HIP 70890" }],
  position: { ra: 10, dec: 60 },
  measurements,
  derived,
  ...more,
});

test("a value agrees within its tolerance, ends included", () => {
  const star = object([measured("parallax", 100, "mas")]);
  const want = (value, tolerance) =>
    checkValue(star, { quantity: "parallax", from: "simbad", value, unit: "mas", tolerance }).ok;
  assert.equal(want(101, 1), true);
  assert.equal(want(101.01, 1), false);
  assert.equal(want(100, 0), true);
  assert.equal(want(100.001, 0), false);
});

test("a missing value, another unit, a limit and a wrong error all fail", () => {
  const want = { quantity: "radius", from: "simbad", value: 1, unit: "R_sun", tolerance: 1 };
  assert.equal(checkValue(object([]), want).why, "is missing");
  assert.match(checkValue(object([measured("radius", 1, "R_earth")]), want).why, /R_earth/);
  const limit = { ...measured("radius", 1, "R_sun"), limit: "upper" };
  assert.match(checkValue(object([limit]), want).why, /limit/);
  const star = object([measured("radius", 1, "R_sun", symmetric(0.01))]);
  assert.equal(checkValue(star, { ...want, error: 0.01 }).ok, true);
  assert.match(checkValue(star, { ...want, error: 0.1 }).why, /error/);
});

test("the first value listed is the one checked, unless any will do", () => {
  const star = object([measured("radius", 1, "R_sun"), measured("radius", 2, "R_sun")]);
  const want = { quantity: "radius", from: "simbad", value: 2, unit: "R_sun", tolerance: 0 };
  assert.equal(checkValue(star, want).ok, false);
  assert.equal(checkValue(star, { ...want, any: true }).ok, true);
});

test("an object is known by its type, identifiers and place", () => {
  const star = object([]);
  assert.deepEqual(checkIdentity(star, { type: "star", is: "GJ 551" }), []);
  assert.equal(checkIdentity(star, { type: "planet", is: "HIP 1", isNot: "HIP 70890" }).length, 3);
  // 1' of right ascension at 60 degrees is half a minute of arc.
  const at = { ra: 10 + 1 / 60, dec: 60, within_arcmin: 0.51 };
  assert.deepEqual(checkIdentity(star, { at }), []);
  assert.equal(checkIdentity(star, { at: { ...at, within_arcmin: 0.49 } }).length, 1);
  assert.equal(checkIdentity({ ...star, position: null }, { at }).length, 1);
});

test("separations hold across 0h and at the pole", () => {
  assert.ok(Math.abs(separation({ ra: 359.5, dec: 0 }, { ra: 0.5, dec: 0 }) - 1) < 1e-9);
  assert.ok(Math.abs(separation({ ra: 0, dec: 89 }, { ra: 180, dec: 89 }) - 2) < 1e-9);
});

test("an error is its larger side, and a zero is none", () => {
  assert.equal(sigma({ kind: "asymmetric", plus: 2, minus: -3 }), 3);
  assert.equal(sigma(symmetric(0)), null);
  assert.equal(sigma(null), null);
});

test("the Sun's own diameter at 1 pc gives one solar radius", () => {
  // A solar diameter is 0.00930093 au, and an au at a parsec is an arcsecond.
  const inputs = [
    measured("angular_diameter_limb_darkened", 9.30093, "mas", symmetric(0.0930093)),
    measured("parallax", 1000, "mas", symmetric(10)),
  ];
  const radius = recompute({ quantity: "radius", inputs });
  assert.ok(Math.abs(radius.value - 1) < 1e-5);
  assert.ok(Math.abs(radius.error - Math.SQRT2 / 100) < 1e-6);
});

test("the nominal Sun's light and heat give one solar radius", () => {
  const inputs = [
    measured("log_luminosity", 0, "log10(L_sun)"),
    measured("effective_temperature", 5772, "K", symmetric(50)),
  ];
  assert.deepEqual(recompute({ quantity: "radius", inputs }), { value: 1, error: null });
});

test("a published distance converts to parsecs with its error", () => {
  const inputs = [measured("distance", 1.17, "kpc", symmetric(0.08))];
  const d = recompute({ quantity: "distance", inputs });
  assert.ok(Math.abs(d.value - 1170) < 1e-9);
  assert.ok(Math.abs(d.error - 80) < 1e-9);
});

test("a derived value must follow from inputs that are the object's own", () => {
  const parallax = measured("parallax", 100, "mas", symmetric(1));
  const distance = {
    quantity: "distance",
    method: "parallax",
    value: 10,
    uncertainty: symmetric(0.1),
    inputs: [parallax],
  };
  assert.deepEqual(checkDerived(object([parallax]), distance), []);
  assert.equal(checkDerived(object([]), distance).length, 1);
  assert.equal(checkDerived(object([parallax]), { ...distance, value: 10.1 }).length, 1);
  assert.equal(checkDerived(object([parallax]), { ...distance, uncertainty: null }).length, 1);
});

test("expected.json is well formed", () => {
  const file = new URL("./expected.json", import.meta.url);
  assert.deepEqual(checkExpected(JSON.parse(readFileSync(file, "utf8"))), []);
});

test("a mistake in the data file is found", () => {
  const value = { quantity: "radius", from: "derived", value: 1, unit: "R_sun", tolerance: 0 };
  const objects = [{ ask: "A", values: [{ ...value, source: "gone" }] }, { ask: "A", values: [] }];
  assert.equal(checkExpected({ sources: {}, objects }).length, 2);
});
