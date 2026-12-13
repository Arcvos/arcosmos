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
import { type Time, moveStar, time } from '@arcosmos/astronomy'
import type { Row } from '../gaia/catalog.ts'
import type { Measurement, ObjectSummary, Position, Source } from './schemas.ts'

export const GAIA_DR3 = 'gaia-dr3'
export const GAIA_DR4 = 'gaia-dr4'
/** The epoch of every Gaia DR3 position, as a Julian year. */
const DR3_EPOCH = 2016
/** The epoch of every Gaia DR4 position, as a Julian year. */
export const DR4_EPOCH = 2017.5

const DR3_PREFIX = '67616961-0003-8'
const DR4_PREFIX = '67616961-0004-8'
const LOW_BITS = 62n
const LOW_MASK = (1n << LOW_BITS) - 1n
/** A source id is a positive 64-bit integer. */
const MAX_SOURCE_ID = (1n << 63n) - 1n

function objectIdOf(prefix: string, sourceId: bigint): string {
  if (sourceId < 0n || sourceId > MAX_SOURCE_ID) throw new RangeError(`not a Gaia source id: ${sourceId}`)
  const high = (sourceId >> LOW_BITS).toString(16).padStart(3, '0')
  // The variant's two bits (10) lead the 64 that hold the low 62 of the source id.
  const low = ((2n << LOW_BITS) | (sourceId & LOW_MASK)).toString(16).padStart(16, '0')
  return `${prefix}${high}-${low.slice(0, 4)}-${low.slice(4)}`
}

function sourceOfObjectId(prefix: string, id: string): bigint | null {
  const text = id.toLowerCase()
  if (!text.startsWith(prefix) || !/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(text)) {
    return null
  }
  const high = BigInt(`0x${text.slice(15, 18)}`)
  const low = BigInt(`0x${text.slice(19, 23)}${text.slice(24)}`) & LOW_MASK
  const sourceId = (high << LOW_BITS) | low
  return sourceId <= MAX_SOURCE_ID ? sourceId : null
}

function designationIdOf(release: string, query: string): bigint | null {
  const match = new RegExp(`^\\s*gaia\\s*${release}\\s+(\\d{1,19})\\s*$`, 'i').exec(query)
  if (!match) return null
  const sourceId = BigInt(match[1])
  return sourceId <= MAX_SOURCE_ID ? sourceId : null
}

/** The id of the object that stands for a Gaia DR3 source with no stored object. */
export const gaiaObjectId = (sourceId: bigint) => objectIdOf(DR3_PREFIX, sourceId)
/** The id of the object that stands for a Gaia DR4 source with no stored object. */
export const gaiaDr4ObjectId = (sourceId: bigint) => objectIdOf(DR4_PREFIX, sourceId)

/** The Gaia DR3 source id an object id stands for, or null if it isn't one of these. */
export const gaiaSourceOfObjectId = (id: string) => sourceOfObjectId(DR3_PREFIX, id)
/** The Gaia DR4 source id an object id stands for, or null if it isn't one of these. */
export const gaiaDr4SourceOfObjectId = (id: string) => sourceOfObjectId(DR4_PREFIX, id)

/** Whether an id is one computed for a Gaia source, of any release. */
export const isGaiaObjectId = (id: string) =>
  gaiaSourceOfObjectId(id) !== null || gaiaDr4SourceOfObjectId(id) !== null

/** The source id a designation names ('Gaia DR3 5853498713190525696', any case or spacing), or null. */
export const gaiaDesignationId = (query: string) => designationIdOf('dr3', query)
/** The source id a Gaia DR4 designation names ('Gaia DR4 …'), or null. */
export const gaiaDr4DesignationId = (query: string) => designationIdOf('dr4', query)

export const gaiaDesignation = (sourceId: bigint) => `Gaia DR3 ${sourceId}`
export const gaiaDr4Designation = (sourceId: bigint) => `Gaia DR4 ${sourceId}`

/** The Gaia DR3 subset holds none of Gaia's class probabilities, so a DR3 source's type is unknown. */
export function gaiaSummary(sourceId: bigint): ObjectSummary {
  return { id: gaiaObjectId(sourceId), canonical_name: gaiaDesignation(sourceId), object_type: null }
}

/** A Gaia DR4 source as an object, typed by gaiaDr4Type from its class columns. */
export function gaiaDr4Summary(sourceId: bigint, type: GaiaDr4Type | null): ObjectSummary {
  return { id: gaiaDr4ObjectId(sourceId), canonical_name: gaiaDr4Designation(sourceId), object_type: type }
}

/** The canonical types DR4's classification can give. */
export type GaiaDr4Type = 'star' | 'galaxy'

/**
 * The probability above which a class is taken, DSC-Combmod's: as Gaia DR3's `classlabel_dsc`
 * took its class. The three classes' probabilities sum to 1, so at most one passes.
 */
export const CLASS_PROBABILITY_MIN = 0.5

/**
 * The canonical type of a Gaia DR4 source that no stored object stands for, from DR4's
 * classification (DR4_CLASS_COLUMNS, from its companion row):
 *
 * - `star` when DSC-Combmod's star probability passes CLASS_PROBABILITY_MIN;
 * - `galaxy` when its quasar or galaxy probability does and ESA's candidate table for that
 *   class also lists it. A quasar is a galaxy's nucleus, and SIMBAD files `QSO` under `G`,
 *   so it is typed as SIMBAD's are. The probabilities alone give impure samples of these
 *   rare classes, which the candidate tables are cleaner lists of;
 * - else null: no probabilities (no BP/RP spectrum), or none decisive.
 */
export function gaiaDr4Type(row: Row | null): GaiaDr4Type | null {
  if (!row) return null
  const passes = (column: string) => {
    const p = row[column]
    return typeof p === 'number' && p > CLASS_PROBABILITY_MIN
  }
  if (passes('classprob_dsc_combmod_star')) return 'star'
  if (passes('classprob_dsc_combmod_quasar') && row.in_qso_candidates === true) return 'galaxy'
  if (passes('classprob_dsc_combmod_galaxy') && row.in_galaxy_candidates === true) return 'galaxy'
  return null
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
 * How a Gaia DR4 source and a DR3 source were found to be one, as resolutions and
 * identifiers name it: by ESA's cross-match (dr3_neighbourhood, DR4's dr3_source_id), or by
 * a shared number confirmed by position (sameSourceByPosition).
 */
export const DR3_NEIGHBOURHOOD = 'dr3_neighbourhood'
export const SAME_SOURCE_ID_AND_POSITION = 'same_source_id_and_position'
export type GaiaMatchMethod = typeof DR3_NEIGHBOURHOOD | typeof SAME_SOURCE_ID_AND_POSITION

/** A source of the other release, and how it was found to be the same one. */
export interface GaiaMatch {
  source: bigint
  by: GaiaMatchMethod
}

/**
 * How far a DR4 source may lie from the DR3 source of its number, once DR3's has moved to
 * DR4's epoch, and how far apart their G magnitudes may be, for the two to be taken for one
 * source (sameSourceByPosition). Measured on 2026-12-13 on the exoplanet candidates' hosts:
 * ESA's cross-match links 8,805 of them to the DR3 source of their own number, 99.9% of them
 * within 13 mas (all within 0.56") and 0.14 mag. Another source in the same order-12 pixel,
 * about 52" across, is arcseconds away.
 */
export const SAME_SOURCE_RADIUS_ARCSEC = 1
export const SAME_SOURCE_MAX_G_DIFFERENCE = 1

/** The columns sameSourceByPosition reads, from each release's row. */
export const SAME_SOURCE_DR4_COLUMNS = ['ra', 'dec', 'phot_g_mean_mag']
export const SAME_SOURCE_DR3_COLUMNS = ['ra', 'dec', 'pmra', 'pmdec', 'parallax', 'phot_g_mean_mag']

let epochs: { dr3: Time; dr4: Time } | null = null

/**
 * Whether a Gaia DR4 source that ESA's cross-match gives no DR3 counterpart is the DR3
 * source of the same number.
 *
 * ESA's dr3_neighbourhood leaves out many sources with a non-single-star solution, whose
 * gaia_source row then has no parallax either: 643 of the exoplanet candidates' 9,581 hosts.
 * 629 of those share their number with a DR3 source, every one within 20 mas of it once moved
 * and within 0.12 mag. A shared number alone proves nothing, since DR4 numbered its sources
 * afresh. So the DR3 source's position, moved from J2016.0 to J2017.5 by its proper motion
 * (and parallax) as moveStar moves a star, must lie within SAME_SOURCE_RADIUS_ARCSEC of DR4's,
 * and the G magnitudes, where both have one, within SAME_SOURCE_MAX_G_DIFFERENCE. Rows are
 * the releases' columns (SAME_SOURCE_DR4_COLUMNS, SAME_SOURCE_DR3_COLUMNS).
 */
export function sameSourceByPosition(dr4: Row, dr3: Row): boolean {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const ra4 = num(dr4.ra), dec4 = num(dr4.dec), ra3 = num(dr3.ra), dec3 = num(dr3.dec)
  if (ra4 === null || dec4 === null || ra3 === null || dec3 === null) return false
  const g4 = num(dr4.phot_g_mean_mag), g3 = num(dr3.phot_g_mean_mag)
  if (g4 !== null && g3 !== null && Math.abs(g4 - g3) > SAME_SOURCE_MAX_G_DIFFERENCE) return false
  let ra = ra3, dec = dec3
  const pmra = num(dr3.pmra), pmdec = num(dr3.pmdec)
  if (pmra !== null && pmdec !== null) {
    epochs ??= {
      dr3: time(DR3_EPOCH, { format: 'jyear' }).tdb,
      dr4: time(DR4_EPOCH, { format: 'jyear' }).tdb,
    }
    const moved = moveStar({
      raDeg: ra3, decDeg: dec3, pmRaCosdecMasYr: pmra, pmDecMasYr: pmdec,
      parallaxMas: num(dr3.parallax), radialVelocityKmS: null,
    }, epochs.dr3, epochs.dr4)
    ra = moved.raDeg
    dec = moved.decDeg
  }
  return separationArcsec(ra, dec, ra4, dec4) <= SAME_SOURCE_RADIUS_ARCSEC
}

/** The great-circle angle in arcseconds between two positions in degrees (haversine). */
function separationArcsec(ra: number, dec: number, ra0: number, dec0: number): number {
  const rad = Math.PI / 180
  const a = Math.sin(((dec - dec0) * rad) / 2) ** 2
    + Math.cos(dec * rad) * Math.cos(dec0 * rad) * Math.sin(((ra - ra0) * rad) / 2) ** 2
  return ((2 * Math.asin(Math.min(1, Math.sqrt(a)))) / rad) * 3600
}

/**
 * The position, with Gaia's errors in ra* and dec and their correlation as an ellipse: the
 * axes are the square roots of the covariance's eigenvalues, the angle that of the major
 * axis east of north. ra_error is the error of ra cos(dec), as Gaia defines it.
 */
export function gaiaPosition(row: Row, source: Source, epoch = DR3_EPOCH): Position | null {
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
  return { ra, dec, unit: 'deg', frame: 'ICRS', epoch, uncertainty, source }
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

const text = (row: Row, column: string): string | null => {
  const value = row[column]
  return typeof value === 'string' && value !== '' ? value : null
}

const FROM_GSP_PHOT = 'A model estimate from GSP-Phot, fitted to the BP/RP spectrum, parallax and photometry: '
  + 'the median, with its 16th and 84th percentiles.'
const FROM_FLAME = 'A model estimate from FLAME, using GSP-Phot\'s parameters and stellar evolution models: '
  + 'the median, with its 16th and 84th percentiles.'
const PREFERRED = 'ESA\'s preferred value for this source.'

/**
 * A Gaia DR4 source's measurements, from its core row and its companion's (one row, as
 * GaiaLookup.dr4 gives it). Values are as published, each with ESA's warnings where they
 * apply: the module a value came from (`basis`, the `*_origin` columns), the flags that call
 * the astrometry or the G photometry unreliable, and the parallax zero-point.
 *
 * The astrophysical parameters are model estimates, never measurements: each takes a quantity
 * ending in `_estimated`, names its pipeline in `basis`, and carries the 16th and 84th
 * percentiles ESA gives as its uncertainty. ESA's preferred value for a source repeats one
 * module's, whose value says so, or else appears on its own, with no uncertainty.
 */
export function gaiaDr4Measurements(row: Row, source: Source): Measurement[] {
  const result: Measurement[] = []
  const unreliableAstrometry = row.unreliable_astrometry === true
    ? 'ESA flags this source\'s astrometry as unreliable (unreliable_astrometry).' : undefined
  const unreliableG = row.unreliable_g_photometry === true
    ? 'ESA flags this source\'s G-band mean flux as unreliable (unreliable_g_photometry).' : undefined
  const add = (quantity: string, column: string, unit: string | null,
               options: { error?: string; basis?: string | null; note?: string; percentiles?: boolean } = {}) => {
    const value = number(row, column)
    if (value === null) return
    let uncertainty: Measurement['uncertainty'] = null
    if (options.percentiles) {
      const p16 = number(row, `${column}_lower`), p84 = number(row, `${column}_upper`)
      if (p16 !== null || p84 !== null) uncertainty = { kind: 'percentiles', p16, p84 }
    } else if (options.error) {
      const sigma = number(row, options.error)
      if (sigma !== null) uncertainty = { kind: 'symmetric', value: sigma }
    }
    result.push({
      quantity, value, unit, uncertainty,
      ...(options.basis ? { basis: options.basis } : {}),
      ...(options.note ? { note: options.note } : {}),
      source,
    })
  }
  const astrometry = text(row, 'astrometry_origin')
  add('parallax', 'parallax', 'mas', {
    error: 'parallax_error', basis: astrometry,
    note: [unreliableAstrometry, 'Subtract parallax_zero_point before computing a distance.'].filter(Boolean).join(' '),
  })
  add('parallax_zero_point', 'tentative_parallax_bias', 'mas', {
    note: 'ESA\'s tentative parallax zero-point for this source (tentative_parallax_bias): the corrected '
      + 'parallax is parallax - parallax_zero_point.',
  })
  add('proper_motion_ra', 'pmra', 'mas/yr', { error: 'pmra_error', basis: astrometry, note: unreliableAstrometry })
  add('proper_motion_dec', 'pmdec', 'mas/yr', { error: 'pmdec_error', basis: astrometry, note: unreliableAstrometry })
  add('radial_velocity', 'radial_velocity', 'km/s', { error: 'radial_velocity_error', basis: text(row, 'radial_velocity_origin') })
  add('magnitude_gaia_g', 'phot_g_mean_mag', 'mag', { basis: text(row, 'g_photometry_origin'), note: unreliableG })
  add('magnitude_gaia_bp', 'phot_bp_mean_mag', 'mag', { basis: text(row, 'colour_origin') })
  add('magnitude_gaia_rp', 'phot_rp_mean_mag', 'mag', { basis: text(row, 'colour_origin') })
  add('magnitude_gaia_grvs', 'grvs_mag', 'mag', { error: 'grvs_mag_error' })
  add('ruwe', 'ruwe', null)
  const variability = text(row, 'phot_variable_flag')
  if (variability) result.push({ quantity: 'photometric_variability', value: variability, unit: null, uncertainty: null, source })

  // Astrophysical parameters: GSP-Phot's, then ESA's preferred value where no module's here
  // is it. ESA's value (teff, logg, mh, ag, ebpminrp) is a copy of one module's, and its
  // origin names only the table (ap_xp holds GSP-Phot and ESP-UCD alike), so a module's
  // value is marked as preferred where it equals ESA's. Proxima Centauri's preferred
  // temperature is ESP-UCD's, and ESA gives it no preferred gravity or metallicity.
  const apOrigin = text(row, 'ap_origin'), extinctionOrigin = text(row, 'extinction_origin')
  const isPreferred = (esa: string, column: string) =>
    typeof row[esa] === 'number' && row[esa] === row[column]
  const library = text(row, 'libname_gspphot')
  const gspPhot = library ? `GSP-Phot (${library} library)` : 'GSP-Phot'
  const gsp = (quantity: string, column: string, unit: string, esa: string | null) =>
    add(quantity, column, unit, {
      basis: gspPhot, percentiles: true,
      note: esa && isPreferred(esa, column) ? `${FROM_GSP_PHOT} ${PREFERRED}` : FROM_GSP_PHOT,
    })
  gsp('effective_temperature_estimated', 'teff_gspphot', 'K', 'teff')
  gsp('log_surface_gravity_estimated', 'logg_gspphot', 'log10(cm/s^2)', 'logg')
  gsp('metallicity_estimated', 'mh_gspphot', 'dex', 'mh')
  gsp('distance_estimated', 'distance_gspphot', 'pc', null)
  gsp('extinction_gaia_g_estimated', 'ag_gspphot', 'mag', 'ag')
  gsp('reddening_gaia_bp_rp_estimated', 'ebpminrp_gspphot', 'mag', 'ebpminrp')
  gsp('radius_estimated', 'radius_gspphot', 'R_sun', null)
  const preferred = (quantity: string, esa: string, unit: string, origin: string | null, modules: string[]) => {
    if (modules.some((column) => isPreferred(esa, column))) return
    add(quantity, esa, unit, { basis: origin, note: `${PREFERRED} No uncertainty is published with it.` })
  }
  preferred('effective_temperature_estimated', 'teff', 'K', apOrigin, ['teff_gspphot', 'teff_espucd'])
  preferred('log_surface_gravity_estimated', 'logg', 'log10(cm/s^2)', apOrigin, ['logg_gspphot'])
  preferred('metallicity_estimated', 'mh', 'dex', apOrigin, ['mh_gspphot'])
  preferred('extinction_gaia_g_estimated', 'ag', 'mag', extinctionOrigin, ['ag_gspphot'])
  preferred('reddening_gaia_bp_rp_estimated', 'ebpminrp', 'mag', extinctionOrigin, ['ebpminrp_gspphot'])

  const flameFlags = text(row, 'flags_flame')
  const flameNote = flameFlags ? `${FROM_FLAME} FLAME's flags: ${flameFlags}.` : FROM_FLAME
  for (const [quantity, column, unit] of [
    ['radius_estimated', 'radius_flame', 'R_sun'], ['luminosity_estimated', 'lum_flame', 'L_sun'],
    ['mass_estimated', 'mass_flame', 'M_sun'], ['age_estimated', 'age_flame', 'Gyr'],
  ] as const) add(quantity, column, unit, { basis: 'FLAME', percentiles: true, note: flameNote })
  add('evolutionary_stage_estimated', 'evolstage_flame', null, { basis: 'FLAME', percentiles: true, note: flameNote })

  const ucdFlags = text(row, 'flags_espucd')
  add('effective_temperature_estimated', 'teff_espucd', 'K', {
    error: 'teff_espucd_uncertainty', basis: 'ESP-UCD',
    note: 'A model estimate for an ultracool dwarf, from its RP spectrum.'
      + (ucdFlags ? ` ESP-UCD's flags: ${ucdFlags}.` : '')
      + (isPreferred('teff', 'teff_espucd') ? ` ${PREFERRED}` : ''),
  })
  const spectralType = text(row, 'spectraltype_espels')
  if (spectralType) {
    const flag = text(row, 'flags_espels_spectraltype')
    result.push({
      quantity: 'spectral_type_estimated', value: spectralType, unit: null, uncertainty: null,
      basis: 'ESP-ELS',
      note: 'A class tag from ESA\'s emission-line star classifier, with no uncertainty.'
        + (flag ? ` Its quality flag: ${flag}.` : ''),
      source,
    })
  }

  for (const kind of ['star', 'quasar', 'galaxy'] as const) {
    add(`class_probability_${kind}`, `classprob_dsc_combmod_${kind}`, null, {
      basis: 'DSC-Combmod',
      note: 'A probability, not a classification.'
        + (kind === 'star' ? '' : ` On its own it gives an impure sample: ESA's ${kind === 'quasar' ? 'quasar' : 'galaxy'} `
          + 'candidate table is the cleaner list.'),
    })
  }
  for (const [column, label] of [['in_qso_candidates', 'quasar candidate'], ['in_galaxy_candidates', 'galaxy candidate']] as const) {
    if (row[column] !== true) continue
    result.push({
      quantity: 'classification', value: label, unit: null, uncertainty: null,
      basis: column === 'in_qso_candidates' ? 'qso_candidates' : 'galaxy_candidates',
      note: `The source is in ESA's ${label} table: a candidate, not a confirmed ${label.split(' ')[0]}.`,
      source,
    })
  }
  return result
}
