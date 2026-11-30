// Gaia sources as objects, without storing any.
//
// Gaia DR3 has 1.81 billion sources, and only those that are named, matched or hosts of
// something have a row in astronomical_objects (about 14.5 million reach one through
// SIMBAD). The rest are read from the Gaia tiles on R2 when asked for by designation, and
// answered as objects built from that one row.
//
// Such an object needs an id every route and link can carry, and a row per lookup would
// grow without bound. So its id is computed from the source id and read back the other
// way: a version-8 UUID (RFC 9562's version for custom schemes), which no stored object
// has, since those are all random, version 4.
//
//   67616961-0003-8bbb-vccc-cccccccccccc
//   'gaia'   DR3  |    |
//                 |    variant (10) and the low 62 bits of the source id
//                 version 8 and the top 2 bits of the source id, in 12 bits
//
// A release has its own marker (0003 is DR3), so the same number in DR4, which names
// another source, gets another id.
import type { Row } from '../gaia/catalog.ts'
import type { Measurement, ObjectSummary, Position, Source } from './schemas.ts'

export const GAIA_DR3 = 'gaia-dr3'
/** The epoch of every Gaia DR3 position, as a Julian year. */
const DR3_EPOCH = 2016

const DR3_PREFIX = '67616961-0003-8'
const LOW_BITS = 62n
const LOW_MASK = (1n << LOW_BITS) - 1n
/** A source id is a positive 64-bit integer. */
const MAX_SOURCE_ID = (1n << 63n) - 1n

/** The id of the object that stands for a Gaia DR3 source with no stored object. */
export function gaiaObjectId(sourceId: bigint): string {
  if (sourceId < 0n || sourceId > MAX_SOURCE_ID) throw new RangeError(`not a Gaia source id: ${sourceId}`)
  const high = (sourceId >> LOW_BITS).toString(16).padStart(3, '0')
  // The variant's two bits (10) lead the 64 that hold the low 62 of the source id.
  const low = ((2n << LOW_BITS) | (sourceId & LOW_MASK)).toString(16).padStart(16, '0')
  return `${DR3_PREFIX}${high}-${low.slice(0, 4)}-${low.slice(4)}`
}

/** The Gaia DR3 source id an object id stands for, or null if it isn't one of these. */
export function gaiaSourceOfObjectId(id: string): bigint | null {
  const text = id.toLowerCase()
  if (!text.startsWith(DR3_PREFIX) || !/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(text)) {
    return null
  }
  const high = BigInt(`0x${text.slice(15, 18)}`)
  const low = BigInt(`0x${text.slice(19, 23)}${text.slice(24)}`) & LOW_MASK
  const sourceId = (high << LOW_BITS) | low
  return sourceId <= MAX_SOURCE_ID ? sourceId : null
}

/** The source id a designation names ('Gaia DR3 5853498713190525696', any case or spacing), or null. */
export function gaiaDesignationId(query: string): bigint | null {
  const match = /^\s*gaia\s*dr3\s+(\d{1,19})\s*$/i.exec(query)
  if (!match) return null
  const sourceId = BigInt(match[1])
  return sourceId <= MAX_SOURCE_ID ? sourceId : null
}

export const gaiaDesignation = (sourceId: bigint) => `Gaia DR3 ${sourceId}`

/** Gaia classifies no source as a star, a galaxy or a quasar in these columns, so the type is unknown. */
export function gaiaSummary(sourceId: bigint): ObjectSummary {
  return { id: gaiaObjectId(sourceId), canonical_name: gaiaDesignation(sourceId), object_type: null }
}

const number = (row: Row, column: string): number | null => {
  const value = row[column]
  return typeof value === 'number' && Number.isFinite(value) ? published(value) : null
}

/**
 * A value as Gaia publishes it. The archive's single-precision columns (errors, magnitudes,
 * correlations) are float32, which a float64 writes out with digits that aren't there:
 * 8.984748840332031 for 8.984749. A value a float32 holds exactly is written with the
 * fewest digits that give the same float32 back.
 */
export function published(value: number): number {
  if (Math.fround(value) !== value) return value
  for (let digits = 1; digits <= 9; digits++) {
    const short = Number(value.toPrecision(digits))
    if (Math.fround(short) === value) return short
  }
  return value
}

/**
 * The position, with Gaia's errors in ra* and dec and their correlation as an ellipse: the
 * axes are the square roots of the covariance's eigenvalues, the angle that of the major
 * axis east of north. ra_error is the error of ra cos(dec), as Gaia defines it.
 */
export function gaiaPosition(row: Row, source: Source): Position | null {
  const ra = row.ra, dec = row.dec
  if (typeof ra !== 'number' || typeof dec !== 'number') return null
  const sigmaRa = number(row, 'ra_error'), sigmaDec = number(row, 'dec_error')
  const corr = number(row, 'ra_dec_corr') ?? 0
  let uncertainty: Position['uncertainty'] = null
  if (sigmaRa !== null && sigmaDec !== null) {
    const a = sigmaRa ** 2, b = sigmaDec ** 2, c = corr * sigmaRa * sigmaDec
    const mean = (a + b) / 2, spread = Math.hypot((a - b) / 2, c)
    const angle = (0.5 * Math.atan2(2 * c, b - a)) * 180 / Math.PI
    uncertainty = {
      kind: 'error_ellipse',
      major: Math.sqrt(mean + spread),
      minor: Math.sqrt(Math.max(0, mean - spread)),
      angle_deg: (angle + 180) % 180,
      unit: 'mas',
    }
  }
  return { ra, dec, unit: 'deg', frame: 'ICRS', epoch: DR3_EPOCH, uncertainty, source }
}

/**
 * The source's measurements, as published. The magnitudes carry no uncertainty: Gaia
 * publishes each flux over its error, not a magnitude error, and the record
 * (`GET /catalogs/gaia-dr3/records/{source_id}`) has those columns.
 */
export function gaiaMeasurements(row: Row, source: Source): Measurement[] {
  const result: Measurement[] = []
  const add = (quantity: string, column: string, unit: string | null, error?: string) => {
    const value = number(row, column)
    if (value === null) return
    const sigma = error ? number(row, error) : null
    result.push({
      quantity, value, unit,
      uncertainty: sigma === null ? null : { kind: 'symmetric', value: sigma },
      source,
    })
  }
  add('parallax', 'parallax', 'mas', 'parallax_error')
  add('proper_motion_ra', 'pmra', 'mas/yr', 'pmra_error')
  add('proper_motion_dec', 'pmdec', 'mas/yr', 'pmdec_error')
  add('radial_velocity', 'radial_velocity', 'km/s', 'radial_velocity_error')
  add('magnitude_gaia_g', 'phot_g_mean_mag', 'mag')
  add('magnitude_gaia_bp', 'phot_bp_mean_mag', 'mag')
  add('magnitude_gaia_rp', 'phot_rp_mean_mag', 'mag')
  add('ruwe', 'ruwe', null)
  return result
}

/** A row with each single-precision value written as published (see `published`). */
export function gaiaRecord(row: Row): Row {
  return Object.fromEntries(Object.entries(row).map(([name, value]) =>
    [name, typeof value === 'number' ? published(value) : value]))
}
