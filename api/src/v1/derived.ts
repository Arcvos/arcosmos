// Values the API computes from published measurements rather than reads from a catalog.
// Each names its method and lists the measurements it was computed from, exactly as the
// object's `measurements` list them, so a reader can check it and recompute it. The
// methods are described on the Object schema's `derived` field.
import type { DerivedValue, Measurement } from './schemas.ts'

/** The astronomical unit (IAU 2012 Resolution B2), in km. */
export const AU_KM = 149_597_870.7
/** The nominal solar radius (IAU 2015 Resolution B3), in km. */
export const SOLAR_RADIUS_KM = 695_700
/** The nominal solar effective temperature (IAU 2015 Resolution B3), in K. */
export const SOLAR_TEMPERATURE_K = 5772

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
 * An estimated diameter whose estimates from different pairs of magnitudes disagree by a
 * chi-square above this is not used: JSDC flags such stars itself (bit 0 of CalFlag).
 * Variable stars and stars with poor photometry are most of them.
 */
export const MAX_ESTIMATE_CHI2 = 5

/**
 * The hand-made compilation of published values (ingest/curated/literature.toml). Its
 * inputs were chosen for a purpose, such as a near-infrared diameter over a molecular-band
 * one, so they come before the catalogs' own.
 */
export const LITERATURE = 'literature'

const LIMB_DARKENED = 'angular_diameter_limb_darkened'
const UNIFORM_DISK = 'angular_diameter_uniform_disk'
const ESTIMATED = 'angular_diameter_limb_darkened_estimated'
const ESTIMATE_CHI2 = 'angular_diameter_estimate_chi2'

const fromLiterature = (m: Measurement) => m.source.catalog === LITERATURE

/** A positive value in `unit` with a positive one-sigma error, not a limit. */
function measured(m: Measurement, unit: string): { value: number; error: number } | null {
  if (m.unit !== unit || m.limit || typeof m.value !== 'number' || !(m.value > 0)) return null
  const u = m.uncertainty
  if (u?.kind !== 'symmetric' || !(u.value > 0)) return null
  return { value: m.value, error: u.value }
}

/**
 * A positive value, not a limit, with its one-sigma error: a symmetric error, or the larger
 * side of an asymmetric one, or null when none is published.
 */
function withError(m: Measurement): { value: number; error: number | null } | null {
  if (m.limit || typeof m.value !== 'number' || !(m.value > 0)) return null
  const u = m.uncertainty
  if (u?.kind === 'symmetric') return { value: m.value, error: u.value > 0 ? u.value : null }
  if (u?.kind === 'asymmetric') {
    const sides = [u.plus, u.minus].filter((s): s is number => s !== null).map(Math.abs)
    return { value: m.value, error: sides.length === 2 && sides.every((s) => s > 0) ? Math.max(...sides) : null }
  }
  return { value: m.value, error: null }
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

/** The most precise of the compilation's candidates when it has one, else of all of them. */
function preferLiterature(candidates: Measurement[], unit: string): Measurement | null {
  return mostPrecise(candidates.filter(fromLiterature), unit) ?? mostPrecise(candidates, unit)
}

/**
 * The measured angular diameter a radius is computed from. `rows` holds the measurements of
 * each catalog row, so a limb-darkened diameter is checked against its own row's uniform
 * disk. The literature compilation's come first.
 */
export function radiusDiameter(rows: Measurement[][]): Measurement | null {
  const candidates = rows.flatMap((row) => {
    const ld = row.find((m) => m.quantity === LIMB_DARKENED)
    if (!ld || typeof ld.value !== 'number') return []
    if (ld.note && SUPERSEDED_NOTE.test(ld.note)) return []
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
 * The distance a radius is computed at: the literature compilation's most precise usable
 * parallax or distance (in pc or kpc, with an error; an asymmetric error counts as its
 * larger side), else the catalogs' parallax (radiusParallax). The compilation's come first
 * because they were added for the purpose: a maser parallax, a cluster's distance, or
 * parallaxes averaged as the paper did (VY CMa's 1.17 kpc, more precise than either).
 * A parallax's relative error is its distance's, to first order.
 */
export function radiusDistance(measurements: Measurement[]): Measurement | null {
  let best: { m: Measurement; relative: number } | null = null
  for (const m of measurements) {
    if (!fromLiterature(m)) continue
    let relative: number
    if (m.quantity === 'parallax') {
      if (!usableParallax(m)) continue
      const v = measured(m, 'mas')!
      relative = v.error / v.value
    } else if (m.quantity === 'distance' && (m.unit === 'pc' || m.unit === 'kpc')) {
      const v = withError(m)
      if (!v?.error) continue
      relative = v.error / v.value
    } else continue
    if (!best || relative < best.relative) best = { m, relative }
  }
  return best?.m ?? radiusParallax(measurements)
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

type Method = DerivedValue['method']

/** R = (theta / 2) * d, in solar radii, with first-order errors; d from a parallax or a distance. */
function radiusAt(diameter: Measurement, distance: Measurement, estimated: boolean): DerivedValue | null {
  const theta = measured(diameter, 'mas')
  if (!theta) return null
  // theta / parallax in mas / mas, or theta in mas times d in kpc, is R in au times 2 (1 mas
  // at 1 kpc is 1 au), so R in solar radii is that times au / (2 R_sun).
  let ratio: number, relative: number, method: Method
  if (distance.quantity === 'parallax') {
    const plx = measured(distance, 'mas')
    if (!plx) return null
    ratio = theta.value / plx.value
    relative = Math.hypot(theta.error / theta.value, plx.error / plx.value)
    method = estimated ? 'estimated_angular_diameter_and_parallax' : 'angular_diameter_and_parallax'
  } else {
    const d = withError(distance)
    if (!d?.error) return null
    const kpc = distance.unit === 'pc' ? 1e-3 : 1
    ratio = theta.value * d.value * kpc
    relative = Math.hypot(theta.error / theta.value, d.error / d.value)
    method = estimated ? 'estimated_angular_diameter_and_distance' : 'angular_diameter_and_distance'
  }
  const value = ratio * AU_KM / (2 * SOLAR_RADIUS_KM)
  return {
    quantity: 'radius',
    value,
    unit: 'R_sun',
    uncertainty: { kind: 'symmetric', value: value * relative },
    method,
    inputs: [diameter, distance],
  }
}

/**
 * A star's radius from its angular diameter and distance (radiusDistance), or null without
 * both. A measured diameter is used when there is one, however precise an estimate is: an
 * estimate rests on relations calibrated on measured diameters, so it can't be better.
 */
export function radiusFromAngularDiameter(rows: Measurement[][]): DerivedValue | null {
  const all = rows.flat()
  const distance = radiusDistance(all)
  if (!distance) return null
  const diameter = radiusDiameter(rows)
  if (diameter) return radiusAt(diameter, distance, false)
  const estimate = estimatedDiameter(rows)
  return estimate ? radiusAt(estimate, distance, true) : null
}

/** A luminosity in solar luminosities, from `luminosity` or `log_luminosity`, with its error. */
function luminosityOf(m: Measurement): { value: number; error: number | null } | null {
  if (m.quantity === 'luminosity' && m.unit === 'L_sun') return withError(m)
  if (m.quantity === 'log_luminosity' && m.unit === 'log10(L_sun)' && typeof m.value === 'number' && !m.limit) {
    const value = 10 ** m.value
    const u = m.uncertainty
    const sides = u?.kind === 'symmetric' ? [u.value]
      : u?.kind === 'asymmetric' ? [u.plus, u.minus].filter((s): s is number => s !== null).map(Math.abs) : []
    const sigma = sides.length > 0 && sides.every((s) => s > 0) ? Math.max(...sides) : null
    return { value, error: sigma === null ? null : value * Math.LN10 * sigma }
  }
  return null
}

/**
 * A star's radius from a luminosity and an effective temperature that one publication in the
 * literature compilation gives together, by the Stefan-Boltzmann law:
 * R / R_sun = sqrt(L / L_sun) * (T_sun / T)^2. With several such publications, the most
 * precise; without errors, the first the compilation lists. Null without a pair.
 */
export function radiusFromLuminosity(measurements: Measurement[]): DerivedValue | null {
  const byPaper = new Map<string, { l?: Measurement; t?: Measurement }>()
  for (const m of measurements) {
    const bibcode = m.reference?.bibcode
    if (!fromLiterature(m) || !bibcode) continue
    const pair = byPaper.get(bibcode) ?? {}
    if (!pair.l && luminosityOf(m)) pair.l = m
    if (!pair.t && m.quantity === 'effective_temperature' && m.unit === 'K' && withError(m)) pair.t = m
    byPaper.set(bibcode, pair)
  }
  let best: { d: DerivedValue; relative: number } | null = null
  for (const { l, t } of byPaper.values()) {
    if (!l || !t) continue
    const lum = luminosityOf(l)!
    const temp = withError(t)!
    const value = Math.sqrt(lum.value) * (SOLAR_TEMPERATURE_K / temp.value) ** 2
    const relative = lum.error !== null && temp.error !== null
      ? Math.hypot(lum.error / (2 * lum.value), 2 * temp.error / temp.value)
      : null
    const d: DerivedValue = {
      quantity: 'radius',
      value,
      unit: 'R_sun',
      uncertainty: relative === null ? null : { kind: 'symmetric', value: value * relative },
      method: 'luminosity_and_temperature',
      inputs: [l, t],
    }
    const rank = relative ?? Infinity
    if (!best || rank < best.relative) best = { d, relative: rank }
  }
  return best?.d ?? null
}

/**
 * Every value the API derives for an object, from the measurements of each of its catalog
 * rows (one list per row, as readRecords gives them). At most one radius: from an angular
 * diameter when one can be placed, else from a luminosity and a temperature.
 */
export function derivedValues(rows: Measurement[][]): DerivedValue[] {
  const radius = radiusFromAngularDiameter(rows) ?? radiusFromLuminosity(rows.flat())
  return radius ? [radius] : []
}
