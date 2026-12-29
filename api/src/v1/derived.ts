// Values the API computes from published measurements rather than reads from a catalog.
// Each names its method and lists the measurements it was computed from, exactly as the
// object's `measurements` list them, so a reader can check it and recompute it. The
// methods are described on the Object schema's `derived` field.
//
// The arithmetic is @arcosmos/astronomy's: how a measurement's error is read (fromMeasurement,
// symmetrized), its units (the IAU's au, nominal solar radius and temperature), its conversion
// of a log luminosity and its first-order propagation of errors, so a client recomputing a
// value with the package gets the same answer.
import { NOMINAL_SOLAR_TEMPERATURE, type Quantity, distanceFromParallax, fromMeasurement, q } from '@arcosmos/astronomy'
import type { DerivedValue, Measurement } from './schemas.ts'

/** A parallax must be at least this many times its error to give a distance. */
export const MIN_PARALLAX_OVER_ERROR = 5

/**
 * A limb-darkened diameter must lie between 1 and this many times the uniform-disk diameter
 * of the same measurement. The correction stays under about 1.12 even for a fully darkened
 * disk, so a value outside the range is something else: JMDC has rows whose limb-darkened
 * column holds the ratio of the two (1.02 to 1.03, beside uniform disks of 1 to 4 mas).
 */
export const MAX_LIMB_DARKENING_RATIO = 1.2

/**
 * JMDC's note on a value its authors later revised: 'See values Updated in 1974MNRAS.167..121H',
 * or for Sirius 'In 1974MNRAS.167..121H with markedly (2.5 sigma) different values'.
 */
export const SUPERSEDED_NOTE = /updated in|different values/i

/**
 * A paper whose diameters in JMDC aren't measurements. Mennesson et al. 2014 searched 47 stars
 * for warm dust with the Keck nuller, and list for each the diameter they took for the star to
 * subtract its own light: Vega's is Aufdenberg et al. 2006's, 61 Cyg A's Kervella et al. 2008's.
 * Algol's 1.35 mas made its radius 4.0 R_sun, where Baron et al. 2012 measure 2.73 ± 0.20.
 */
export const ADOPTED_DIAMETERS = '2014ApJ...797..119M'

/**
 * JMDC rows under the wrong star, by record and paper: another star of the paper's. Two are of the
 * star of the same constellation whose letter is upsilon, not nu.
 */
export const MISFILED_DIAMETERS = [
  // Wittkowski et al. 2017's check star, upsilon Cet: 5.89 mas, where nu Cet is about 1.2.
  { record: 'HD16161', bibcode: '2017A&A...601A...3W' },
  // Zhao et al. 2011's planet host, upsilon And: 1.121 mas, where nu And is about 0.26.
  { record: 'HD4727', bibcode: '2011PASP..123..964Z' },
  // kappa Aqr's 5.9 ± 1.0 mas is 56 Gem's, the next line of Beavers et al.'s Table I, which JMDC
  // lists under 56 Gem too. Their own four for kappa Aqr conflict (under 2, 2.5, 3.6 and under 2
  // mas), and they read them as an upper limit of about 3 mas.
  { record: 'HD214376', bibcode: '1981AJ.....86.1404B' },
]

/**
 * Widths their own paper gives grounds to doubt, by the same key. Hutter et al. 1989 report that
 * for stars they predict to be under 5 mas their widths come out "systematically (up to 2 times)
 * larger", put it down to their calibration, and add in proof that their errors may be twice as
 * large. They give beta Sge 4.4 ± 0.4 mas, where van Belle et al. 2009 measure 1.765 (which the
 * literature compilation has, since JMDC's limb-darkened column holds a ratio for it). They give
 * lambda Her 4.6 ± 0.4, where JSDC estimates 2.9 and nobody else has measured it.
 */
export const DOUBTED_DIAMETERS = [
  { record: 'HD185958', bibcode: '1989ApJ...340.1103H' },
  { record: 'HD158899', bibcode: '1989ApJ...340.1103H' },
]

/**
 * A paper whose errors JMDC copied 10 to 100 times too small, in all 16 of its rows: Cruzalèbes
 * et al. 2013 write 6.92(11) mas for Canopus, an error of 0.11, and JMDC gives 0.0011. The
 * widths are the paper's, but by these errors they would always win as the most precise.
 */
export const MISCOPIED_ERRORS = '2013MNRAS.434..437C'

/** Whether a row's diameter was measured, on the star it's listed under, with the error its paper gives. */
function measuresItsStar(m: Measurement): boolean {
  const bibcode = m.reference?.bibcode
  return bibcode !== ADOPTED_DIAMETERS && (bibcode !== MISCOPIED_ERRORS || fromLiterature(m))
    && ![...MISFILED_DIAMETERS, ...DOUBTED_DIAMETERS]
      .some((row) => row.record === m.source.record && row.bibcode === bibcode)
}

/**
 * An estimated diameter whose estimates from different pairs of magnitudes disagree by a
 * chi-square above this is not used: JSDC flags such stars itself (bit 0 of CalFlag).
 * Variable stars and stars with poor photometry are most of them.
 */
export const MAX_ESTIMATE_CHI2 = 5

/**
 * The hand-made compilation of published values (ingest/curated/literature.toml). Its
 * inputs were chosen for a purpose, such as a near-infrared diameter over a molecular-band
 * one, so they come before the catalogs' own. Where its papers disagree, its curators decide
 * by the order they list a star's values in (the file's Precedence rules), so the first
 * usable one is taken, never the most precise.
 */
export const LITERATURE = 'literature'

const LIMB_DARKENED = 'angular_diameter_limb_darkened'
const UNIFORM_DISK = 'angular_diameter_uniform_disk'
const ESTIMATED = 'angular_diameter_limb_darkened_estimated'
const ESTIMATE_CHI2 = 'angular_diameter_estimate_chi2'

const fromLiterature = (m: Measurement) => m.source.catalog === LITERATURE

/**
 * A quantity's one-sigma error as these rules read it: a symmetric error, or the larger side of
 * an asymmetric one or of percentiles (@arcosmos/astronomy's symmetrized("larger")). Null when
 * unknown, when a side is missing, or when zero, which a catalog writes for none. An error
 * ellipse (only proper motions carry one) gives none.
 */
function sigmaOf(x: Quantity): number | null {
  if (x.uncertainty?.kind === 'error_ellipse') return null
  const sigma = x.symmetrized('larger').sigma
  return sigma !== null && sigma > 0 ? sigma : null
}

/** A positive value in `unit` with a one-sigma error (sigmaOf), not a limit. */
function measured(m: Measurement, unit: string): { value: number; error: number } | null {
  if (m.unit !== unit) return null
  const v = withError(m)
  return v?.error ? { value: v.value, error: v.error } : null
}

/** A positive value, not a limit, with its one-sigma error (sigmaOf), null when none is published. */
function withError(m: Measurement): { value: number; error: number | null } | null {
  if (m.limit || typeof m.value !== 'number' || !(m.value > 0)) return null
  return { value: m.value, error: sigmaOf(fromMeasurement(m)) }
}

/** The input with the smallest relative error; the first of equals, so the catalog's order decides. */
function mostPrecise(candidates: Measurement[], unit: string): Measurement | null {
  let best: { m: Measurement; relative: number } | null = null
  for (const m of candidates) {
    const v = measured(m, unit)
    if (!v) continue
    const relative = v.error / v.value
    if (!best || relative < best.relative) best = { m, relative }
  }
  return best?.m ?? null
}

/** The compilation's first usable candidate, in the order it lists them, else the most precise. */
function preferLiterature(candidates: Measurement[], unit: string): Measurement | null {
  return candidates.find((m) => fromLiterature(m) && measured(m, unit)) ?? mostPrecise(candidates, unit)
}

/**
 * The measured angular diameter a radius is computed from. `rows` holds the measurements of
 * each catalog row, so a limb-darkened diameter is checked against its own row's uniform
 * disk. The literature compilation's first usable one comes before any other.
 */
export function radiusDiameter(rows: Measurement[][]): Measurement | null {
  const candidates = rows.flatMap((row) => {
    const ld = row.find((m) => m.quantity === LIMB_DARKENED)
    if (!ld || typeof ld.value !== 'number') return []
    if (ld.note && SUPERSEDED_NOTE.test(ld.note)) return []
    if (!measuresItsStar(ld)) return []
    const ud = row.find((m) => m.quantity === UNIFORM_DISK)
    if (ud && typeof ud.value === 'number' && ud.unit === ld.unit && ud.value > 0) {
      const ratio = ld.value / ud.value
      if (ratio < 1 || ratio > MAX_LIMB_DARKENING_RATIO) return []
    }
    return [ld]
  })
  return preferLiterature(candidates, 'mas')
}

/** A parallax positive and at least MIN_PARALLAX_OVER_ERROR times its error. */
function usableParallax(m: Measurement): boolean {
  if (m.quantity !== 'parallax') return false
  const v = measured(m, 'mas')
  return v !== null && v.value >= MIN_PARALLAX_OVER_ERROR * v.error
}

/** The catalogs' parallax a radius is computed from: SIMBAD's when usable, else the most precise. */
export function radiusParallax(measurements: Measurement[]): Measurement | null {
  const usable = measurements.filter(usableParallax)
  return usable.find((m) => m.source.catalog === 'simbad') ?? mostPrecise(usable, 'mas')
}

/**
 * The distance a radius is computed at: the literature compilation's first usable parallax
 * or distance (in pc or kpc, with an error), in the order it lists them, else the catalogs'
 * parallax (radiusParallax). The compilation's come first because they were added for the
 * purpose: a maser parallax, a cluster's distance, or parallaxes averaged as the paper did
 * (VY CMa's 1.17 kpc, listed before the two it averages).
 */
export function radiusDistance(measurements: Measurement[]): Measurement | null {
  const curated = measurements.find((m) => fromLiterature(m) && (usableParallax(m) || curatedDistance(m)))
  return curated ?? radiusParallax(measurements)
}

/** A distance a radius may be computed at: in pc or kpc, with an error. */
function curatedDistance(m: Measurement): boolean {
  return m.quantity === 'distance' && (m.unit === 'pc' || m.unit === 'kpc') && !!withError(m)?.error
}

/**
 * The estimated angular diameter a radius falls back on: the most precise of those whose
 * row's chi-square, when it gives one, is at most MAX_ESTIMATE_CHI2.
 */
export function estimatedDiameter(rows: Measurement[][]): Measurement | null {
  const candidates = rows.flatMap((row) => {
    const estimate = row.find((m) => m.quantity === ESTIMATED)
    if (!estimate) return []
    const chi2 = row.find((m) => m.quantity === ESTIMATE_CHI2)
    if (chi2 && typeof chi2.value === 'number' && chi2.value > MAX_ESTIMATE_CHI2) return []
    return [estimate]
  })
  return mostPrecise(candidates, 'mas')
}

/**
 * Whether a source publishes the star's radius: a `radius` in solar radii that isn't a limit,
 * with or without an error, as the literature compilation and the Exoplanet Archive's hosts
 * give one. A model's (Gaia DR4's `radius_estimated`) is another quantity, so never counts. The
 * website ranks a star's radii by the same test (starRadius in its sizes/radius.ts).
 */
function hasPublishedRadius(measurements: Measurement[]): boolean {
  return measurements.some((m) => m.quantity === 'radius' && m.unit === 'R_sun' && withError(m) !== null)
}

type Method = DerivedValue['method']

/** Exact factors: an error of 0 leaves the other operand's error as it is. */
const AU = q(1, 'AU', { sigma: 0 })
const RADIAN = q(1, 'rad', { sigma: 0 })
const SOLAR_LUMINOSITY = q(1, 'L_sun', { sigma: 0 })
const SOLAR_RADIUS = q(1, 'R_sun', { sigma: 0 })
const SOLAR_TEMPERATURE = q(NOMINAL_SOLAR_TEMPERATURE, 'K', { sigma: 0 })

/** A value and its one-sigma error (null when none is published) as a quantity. */
const quantityOf = (v: { value: number; error: number | null }, unit: string) =>
  q(v.value, unit, v.error === null ? {} : { sigma: v.error })

/** A derived radius from a quantity of length, in solar radii, with its one sigma. */
function radius(r: Quantity, method: Method, inputs: Measurement[]): DerivedValue {
  const inSolarRadii = r.as('length').to('R_sun')
  const sigma = inSolarRadii.sigma
  return {
    quantity: 'radius',
    value: inSolarRadii.value,
    unit: 'R_sun',
    uncertainty: sigma === null ? null : { kind: 'symmetric', value: sigma },
    method,
    inputs,
  }
}

/** R = (theta / 2) * d, in solar radii, with first-order errors; d from a parallax or a distance. */
function radiusAt(diameter: Measurement, distance: Measurement, estimated: boolean): DerivedValue | null {
  const theta = measured(diameter, 'mas')
  if (!theta) return null
  const half = quantityOf(theta, 'mas').div(2)
  if (distance.quantity === 'parallax') {
    const plx = measured(distance, 'mas')
    if (!plx) return null
    // An angle over a parallax is a length in au: 1 mas seen at a parallax of 1 mas is 1 au.
    const method = estimated ? 'estimated_angular_diameter_and_parallax' : 'angular_diameter_and_parallax'
    return radius(half.div(quantityOf(plx, 'mas')).times(AU), method, [diameter, distance])
  }
  const d = withError(distance)
  if (!d?.error || (distance.unit !== 'pc' && distance.unit !== 'kpc')) return null
  // Small angles: the radius is the angle in radians times the distance.
  const method = estimated ? 'estimated_angular_diameter_and_distance' : 'angular_diameter_and_distance'
  return radius(half.div(RADIAN).times(quantityOf(d, distance.unit)), method, [diameter, distance])
}

/**
 * A star's radius from its angular diameter and distance (radiusDistance), or null without
 * both. A measured diameter is used when there is one, however precise an estimate is: an
 * estimate rests on relations calibrated on measured diameters, so it can't be better. Nor is
 * an estimate used for a star with a published radius, which comes before it: papers fit the
 * star itself, where the estimate takes a close pair's blended light for one star's (Algol's
 * is 3.7 R_sun, measured at 2.73).
 */
export function radiusFromAngularDiameter(rows: Measurement[][]): DerivedValue | null {
  const all = rows.flat()
  const distance = radiusDistance(all)
  if (!distance) return null
  const diameter = radiusDiameter(rows)
  if (diameter) return radiusAt(diameter, distance, false)
  if (hasPublishedRadius(all)) return null
  const estimate = estimatedDiameter(rows)
  return estimate ? radiusAt(estimate, distance, true) : null
}

/**
 * A luminosity in solar luminosities, from `luminosity` or `log_luminosity`, with its error. A
 * log luminosity is converted by @arcosmos/astronomy, which converts each end of its error:
 * 5.25 ± 0.1 is 177,828 +46,044 / -36,574 L_sun. The larger side then counts, as for any
 * asymmetric error.
 */
function luminosityOf(m: Measurement): { value: number; error: number | null } | null {
  const linear = m.quantity === 'luminosity' && m.unit === 'L_sun'
  const log = m.quantity === 'log_luminosity' && m.unit === 'log10(L_sun)'
  if (!(linear || log) || m.limit || typeof m.value !== 'number') return null
  const lum = fromMeasurement(m).to('L_sun')
  return lum.value > 0 ? { value: lum.value, error: sigmaOf(lum) } : null
}

/**
 * A star's radius from a luminosity and an effective temperature that one publication in the
 * literature compilation gives together, by the Stefan-Boltzmann law:
 * R / R_sun = sqrt(L / L_sun) * (T_sun / T)^2. With several such publications, the first
 * luminosity the compilation lists whose publication also gives a temperature (its first),
 * whatever their errors. Null without a pair.
 */
export function radiusFromLuminosity(measurements: Measurement[]): DerivedValue | null {
  const curated = measurements.filter((m) => fromLiterature(m) && m.reference?.bibcode)
  for (const l of curated) {
    const luminosity = luminosityOf(l)
    if (!luminosity) continue
    const t = curated.find((m) => m.reference!.bibcode === l.reference!.bibcode
      && m.quantity === 'effective_temperature' && m.unit === 'K' && withError(m))
    if (!t) continue
    const lum = quantityOf(luminosity, 'L_sun').div(SOLAR_LUMINOSITY)
    const temp = SOLAR_TEMPERATURE.div(quantityOf(withError(t)!, 'K'))
    return radius(lum.pow(0.5).times(temp.pow(2)).times(SOLAR_RADIUS), 'luminosity_and_temperature', [l, t])
  }
  return null
}

/** The units a published distance may be in to give a distance from the Sun. */
const DISTANCE_UNITS = ['pc', 'kpc', 'ly']

/** A published distance in a unit of length, positive and not a limit, with or without an error. */
function publishedDistance(m: Measurement): boolean {
  return m.quantity === 'distance' && DISTANCE_UNITS.includes(m.unit ?? '') && withError(m) !== null
}

/** A measurement a distance from the Sun is computed from: a parallax or a distance. */
const isDistanceInput = (m: Measurement) => m.quantity === 'parallax' || m.quantity === 'distance'

/**
 * The measurement an object's distance from the Sun comes from: the one its radius was
 * computed at, so the two agree; else the one a radius would be computed at (radiusDistance:
 * the literature compilation's first usable parallax or distance, else SIMBAD's usable
 * parallax, else the most precise usable one); else the first distance published, with or
 * without an error. Null when none of those is known.
 */
export function distanceInput(measurements: Measurement[], radius: DerivedValue | null): Measurement | null {
  return radius?.inputs.find(isDistanceInput) ?? radiusDistance(measurements) ?? measurements.find(publishedDistance) ?? null
}

/**
 * Whether more parallaxes (Gaia DR4's, read apart from the catalogs' records) could change the
 * distance from the Sun the others give: not when the radius was computed at its own distance,
 * nor when the literature compilation or SIMBAD gives it, since those come before the most
 * precise parallax.
 */
export function distanceSettled(derived: DerivedValue[]): boolean {
  if (derived.some((d) => d.quantity === 'radius' && d.inputs.some(isDistanceInput))) return true
  const input = derived.find((d) => d.quantity === 'distance')?.inputs[0]
  if (!input) return false
  if (fromLiterature(input)) return usableParallax(input) || curatedDistance(input)
  return input.source.catalog === 'simbad' && input.quantity === 'parallax'
}

/**
 * An object's distance from the Sun, in parsecs, from the measurement distanceInput chooses:
 * 1000 / parallax, with one sigma `d * sigma_parallax / parallax` to first order, or a published
 * distance converted to parsecs, an asymmetric error counting as its larger side.
 */
export function distanceFromSun(measurements: Measurement[], radius: DerivedValue | null): DerivedValue | null {
  const input = distanceInput(measurements, radius)
  if (!input) return null
  let d: Quantity
  if (input.quantity === 'parallax') {
    const plx = measured(input, 'mas')
    if (!plx) return null
    d = distanceFromParallax(quantityOf(plx, 'mas').as('angle'))
  } else {
    const v = withError(input)
    if (!v || !input.unit) return null
    d = quantityOf(v, input.unit).to('pc')
  }
  return {
    quantity: 'distance',
    value: d.value,
    unit: 'pc',
    uncertainty: d.sigma === null ? null : { kind: 'symmetric', value: d.sigma },
    method: input.quantity === 'parallax' ? 'parallax' : 'published_distance',
    inputs: [input],
  }
}

/**
 * Every value the API derives for an object, from the measurements of each of its catalog
 * rows (one list per row, as readRecords gives them), and `others` read apart from them
 * (Gaia DR4's). At most one radius: from an angular diameter when one can be placed (an
 * estimated one only when no radius is published), else from a luminosity and a temperature.
 * Then the distance from the Sun (distanceFromSun),
 * which the catalogs' rows and the others share.
 */
export function derivedValues(rows: Measurement[][], others: Measurement[] = []): DerivedValue[] {
  const radius = radiusFromAngularDiameter(rows) ?? radiusFromLuminosity(rows.flat())
  const distance = distanceFromSun([...rows.flat(), ...others], radius)
  return [radius, distance].filter((d) => d !== null)
}
