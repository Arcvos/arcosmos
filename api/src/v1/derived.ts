// Values the API computes from published measurements rather than reads from a catalog.
// Each names its method and lists the measurements it was computed from, exactly as the
// object's `measurements` list them, so a reader can check it and recompute it. The
// methods are described on the Object schema's `derived` field.
import type { DerivedValue, Measurement } from './schemas.ts'

/** The astronomical unit (IAU 2012 Resolution B2), in km. */
export const AU_KM = 149_597_870.7
/** The nominal solar radius (IAU 2015 Resolution B3), in km. */
export const SOLAR_RADIUS_KM = 695_700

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

const LIMB_DARKENED = 'angular_diameter_limb_darkened'
const UNIFORM_DISK = 'angular_diameter_uniform_disk'

/** A positive value in `unit` with a positive one-sigma error, not a limit. */
function measured(m: Measurement, unit: string): { value: number; error: number } | null {
  if (m.unit !== unit || m.limit || typeof m.value !== 'number' || !(m.value > 0)) return null
  const u = m.uncertainty
  if (u?.kind !== 'symmetric' || !(u.value > 0)) return null
  return { value: m.value, error: u.value }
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

/**
 * The angular diameter a radius is computed from. `rows` holds the measurements of each
 * catalog row, so a limb-darkened diameter is checked against its own row's uniform disk.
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
  return mostPrecise(candidates, 'mas')
}

/** The parallax a radius is computed from: SIMBAD's when usable, or else the most precise. */
export function radiusParallax(measurements: Measurement[]): Measurement | null {
  const usable = measurements.filter((m) => {
    if (m.quantity !== 'parallax') return false
    const v = measured(m, 'mas')
    return v !== null && v.value >= MIN_PARALLAX_OVER_ERROR * v.error
  })
  return usable.find((m) => m.source.catalog === 'simbad') ?? mostPrecise(usable, 'mas')
}

/** A star's radius from its angular diameter and parallax, or null without both. */
export function radiusFromAngularDiameter(rows: Measurement[][]): DerivedValue | null {
  const diameter = radiusDiameter(rows)
  const parallax = radiusParallax(rows.flat())
  const theta = diameter && measured(diameter, 'mas')
  const plx = parallax && measured(parallax, 'mas')
  if (!diameter || !parallax || !theta || !plx) return null
  // R = (theta / 2) * d, with theta in radians and d = 1 / parallax; theta / parallax in
  // mas / mas is R in au times 2, so R in solar radii is (theta / parallax) * au / (2 R_sun).
  const value = (theta.value / plx.value) * AU_KM / (2 * SOLAR_RADIUS_KM)
  const relative = Math.hypot(theta.error / theta.value, plx.error / plx.value)
  return {
    quantity: 'radius',
    value,
    unit: 'R_sun',
    uncertainty: { kind: 'symmetric', value: value * relative },
    method: 'angular_diameter_and_parallax',
    inputs: [diameter, parallax],
  }
}

/**
 * Every value the API derives for an object, from the measurements of each of its catalog
 * rows (one list per row, as readRecords gives them).
 */
export function derivedValues(rows: Measurement[][]): DerivedValue[] {
  return [radiusFromAngularDiameter(rows)].filter((d): d is DerivedValue => d !== null)
}
