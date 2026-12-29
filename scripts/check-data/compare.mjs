// The comparing half of scripts/check-data.mjs: plain functions from an API answer and an
// expected value to a verdict, with no requests. Tested by compare.test.mjs.

/** The IAU's au over the nominal solar radius, both in meters (IAU 2012 B2, 2015 B3). */
const AU_IN_SOLAR_RADII = 149597870700 / 695700000;
const MAS = Math.PI / 180 / 3600e3;
/** The nominal Sun's temperature, K (IAU 2015 B3). */
const SUN_K = 5772;
/** Parsecs in each unit a distance is published in. */
const PARSECS = { pc: 1, kpc: 1000, ly: 1 / 3.261563777167433 };

/** Relative room for the arithmetic of a recomputed value, not for a difference in method. */
const ROUNDING = 1e-6;
/** An expected `error` agrees within this share of itself: papers round theirs. */
const ERROR_SHARE = 0.02;

/** A published error's two sides, [plus, minus], or null where there is none to read. */
export function sides(uncertainty) {
  if (!uncertainty) return null;
  if (uncertainty.kind === "symmetric") return [uncertainty.value, uncertainty.value];
  if (uncertainty.kind === "asymmetric")
    return [Math.abs(uncertainty.plus), Math.abs(uncertainty.minus)];
  return null;
}

/** The one-sigma error the API computes with: the larger side, a zero counting as none. */
export function sigma(uncertainty) {
  const both = sides(uncertainty);
  const larger = both ? Math.max(...both) : 0;
  return larger > 0 ? larger : null;
}

const close = (a, b, share) => Math.abs(a - b) <= share * Math.abs(b);

/** Degrees between two positions, by the haversine. */
export function separation(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.dec - a.dec) * rad) / 2) ** 2 +
    Math.cos(a.dec * rad) * Math.cos(b.dec * rad) * Math.sin(((b.ra - a.ra) * rad) / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / rad;
}

/** The values an expectation is about: `derived`, or a catalog's, in the order listed. */
function candidates(object, expected) {
  if (expected.from === "derived")
    return object.derived.filter((m) => m.quantity === expected.quantity);
  const all = object.measurements.filter(
    (m) => m.quantity === expected.quantity && m.source.catalog === expected.from,
  );
  // The first listed is the one the API and the apps take, unless any will do.
  return expected.any ? all : all.slice(0, 1);
}

function agrees(m, expected) {
  if (m.unit !== expected.unit) return `is in ${m.unit}, not ${expected.unit}`;
  if (m.limit) return `is a limit (${m.limit})`;
  // A tolerance of 0 is a copy: only float noise is forgiven.
  const room = Math.max(expected.tolerance, Math.abs(expected.value) * 1e-9);
  if (!(Math.abs(m.value - expected.value) <= room)) return "is off";
  if (expected.error !== undefined) {
    const error = sigma(m.uncertainty);
    if (error === null) return "has no error";
    if (!close(error, expected.error, ERROR_SHARE))
      return `has an error of ${error}, not ${expected.error}`;
  }
  return null;
}

/** One expected value against an object's answer: `{ ok, got, why }`. */
export function checkValue(object, expected) {
  const found = candidates(object, expected);
  if (found.length === 0) return { ok: false, got: null, why: "is missing" };
  const verdicts = found.map((m) => ({ got: m.value, why: agrees(m, expected) }));
  const best = verdicts.find((v) => v.why === null) ?? verdicts[0];
  return { ok: best.why === null, ...best };
}

/** Which object it is: its type, an identifier it must have or not have, and its place. */
export function checkIdentity(object, expected) {
  const wrong = [];
  // Spacing varies between catalogs ("GJ  551"), so it doesn't count.
  const has = (name) =>
    object.identifiers.some((i) => i.identifier.replace(/\s+/g, "") === name.replace(/\s+/g, ""));
  if (expected.type && object.object_type !== expected.type)
    wrong.push(`is typed ${object.object_type}, not ${expected.type}`);
  if (expected.is && !has(expected.is)) wrong.push(`isn't ${expected.is}`);
  if (expected.isNot && has(expected.isNot)) wrong.push(`is ${expected.isNot}`);
  if (expected.at) {
    const arcmin = object.position ? separation(object.position, expected.at) * 60 : Infinity;
    if (arcmin > expected.at.within_arcmin)
      wrong.push(`is ${arcmin.toFixed(1)}' from ${expected.at.ra} ${expected.at.dec}`);
  }
  return wrong;
}

/** A derived value worked out again from its own inputs: `{ value, error }`, or null. */
export function recompute(derived) {
  const inputs = derived.inputs;
  const of = (...names) => inputs.find((m) => names.includes(m.quantity));
  const relative = (m) => {
    const s = sigma(m.uncertainty);
    return s === null ? null : s / m.value;
  };
  const both = (a, b) => (a === null || b === null ? null : Math.hypot(a, b));
  const result = (value, share) => ({ value, error: share === null ? null : share * value });

  const parallax = of("parallax");
  const distance = of("distance");
  const parsecs = parallax ? 1000 / parallax.value : distance && distance.value * PARSECS[distance.unit];
  const away = parallax ?? distance;

  if (derived.quantity === "distance") return away ? result(parsecs, relative(away)) : null;
  if (derived.quantity !== "radius") return null;

  const diameter = of("angular_diameter_limb_darkened", "angular_diameter_limb_darkened_estimated");
  if (diameter && away) {
    // Half the angle times the distance; a parsec is an au over an arcsecond.
    const au = ((diameter.value * MAS) / 2) * (parsecs / (1000 * MAS));
    return result(au * AU_IN_SOLAR_RADII, both(relative(diameter), relative(away)));
  }
  const light = of("log_luminosity", "luminosity");
  const heat = of("effective_temperature");
  if (light && heat) {
    let suns = light.value;
    let share = relative(light);
    if (light.unit === "log10(L_sun)") {
      suns = 10 ** light.value;
      const ends = sides(light.uncertainty);
      share = sigma(light.uncertainty) === null ? null : Math.max(10 ** ends[0] - 1, 1 - 10 ** -ends[1]);
    } else if (light.unit !== "L_sun") return null;
    const hot = relative(heat);
    return result(
      Math.sqrt(suns) * (SUN_K / heat.value) ** 2,
      both(share === null ? null : share / 2, hot === null ? null : 2 * hot),
    );
  }
  return null;
}

/** Whether a derived value follows from its inputs, and those are the object's own: problems. */
export function checkDerived(object, derived) {
  const wrong = [];
  const own = (input) =>
    object.measurements.some(
      (m) =>
        m.quantity === input.quantity &&
        m.value === input.value &&
        m.unit === input.unit &&
        m.source.catalog === input.source.catalog,
    );
  for (const input of derived.inputs)
    if (!own(input)) wrong.push(`its input ${input.quantity} ${input.value} isn't among the measurements`);
  const again = recompute(derived);
  if (!again) return [...wrong, `can't be worked out from ${derived.method}`];
  if (!close(derived.value, again.value, ROUNDING))
    wrong.push(`is ${derived.value}, but its inputs give ${again.value}`);
  const error = sigma(derived.uncertainty);
  if ((error === null) !== (again.error === null) || (error !== null && !close(error, again.error, ROUNDING)))
    wrong.push(`has an error of ${error}, but its inputs give ${again.error}`);
  return wrong;
}

/** Mistakes in the data file itself, so a typo isn't read as agreement. */
export function checkExpected({ sources, objects }) {
  const wrong = [];
  const known = (key, where) => {
    if (!sources[key]) wrong.push(`${where}: no source "${key}"`);
  };
  const asked = new Set();
  for (const o of objects) {
    if (asked.has(o.ask)) wrong.push(`${o.ask}: listed twice`);
    asked.add(o.ask);
    if (o.is || o.isNot) known(o.isSource, o.ask);
    if (o.at) known(o.at.source, o.ask);
    for (const v of o.values) {
      const where = `${o.ask}, ${v.quantity}`;
      known(v.source, where);
      if (!Number.isFinite(v.value) || !(v.tolerance >= 0) || !v.unit || !v.from)
        wrong.push(`${where}: needs a value, a tolerance, a unit and a from`);
    }
  }
  for (const [key, s] of Object.entries(sources))
    if (!s.cite || !s.url) wrong.push(`source "${key}": needs a cite and a url`);
  return wrong;
}
