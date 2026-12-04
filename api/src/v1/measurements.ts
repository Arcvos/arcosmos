// Measurements read from an object's catalog records, each with its unit, uncertainty,
// reference and source exactly as the catalog publishes them. Nothing is converted,
// averaged or combined: a SIMBAD parallax and a CNS5 parallax are two measurements.
// A measurement's shape, and the units it is written in, are MeasurementSchema in
// schemas.ts. proper_motion_ra is mu_alpha* = mu_alpha cos(dec) in every catalog here.
import type { Sql } from '../db.ts'
import { bibcodeReference, htmlLinkReference } from './envelope.ts'
import type { Measurement, Reference, Source, Uncertainty } from './schemas.ts'

export type Row = Record<string, unknown>

type UncertaintySpec =
  | { kind: 'symmetric'; column: string }
  | { kind: 'asymmetric'; plus: string; minus: string }
  /** A symmetric error when `error` is set, else an asymmetric one, both sides positive as written. */
  | { kind: 'either'; error: string; plus: string; minus: string }
  | { kind: 'error_ellipse'; major: string; minor: string; angle: string; unit: string }
  | { kind: 'percentiles'; p16: string; p84: string }

interface QuantitySpec {
  /** The quantity, or the column naming it, in a table with one row per value. */
  quantity: string | { column: string }
  value: string
  /** The unit, or the column holding it. */
  unit: string | null | { column: string }
  uncertainty?: UncertaintySpec
  /** Limit flag column: 1 means an upper limit, -1 a lower limit. */
  limit?: string
  /** The column saying what the value is of or how it was obtained, or the columns it's written from. */
  basis?: string | { columns: string[]; text: (row: Row) => string | null }
  quality?: string
  /** Column holding the catalog's free-text note on the value. */
  note?: string
  reference?: { column: string; format: 'bibcode' | 'html_link' }
  /** Read the quantity only when this column's value is (or isn't) one of these. */
  when?: { column: string; in?: string[]; notIn?: string[] }
  /** True of a row where the catalog wrote a placeholder, not a value. Reads `columns`. */
  placeholder?: { columns: string[]; test: (row: Row) => boolean }
}

export interface RecordTable {
  /** View serving the catalog's active release. */
  table: string
  /** Column holding the record key. */
  key: string
  /** When several rows share a key, the first by this column is read, or all in this order. */
  order?: string
  /**
   * 'all' when a record is every row with its key, as JMDC's are (a star, with one row
   * per published measurement). Otherwise a record is one row.
   */
  rows?: 'all'
  /** Rows in the order of these values of a column (SIMBAD's magnitudes, U to K). */
  rank?: { column: string; values: readonly string[] }
  /** Further columns the caller reads from the row. */
  extra?: string[]
  quantities: QuantitySpec[]
  /** Tables holding more of the record's values, a row per value, read by the same key. */
  companions?: RecordTable[]
}

const symmetric = (column: string): UncertaintySpec => ({ kind: 'symmetric', column })

/** NASA Exoplanet Archive columns come with err1, err2, a limit flag and a reference. */
function archive(quantity: string, column: string, unit: string | null,
                 more: Partial<QuantitySpec> = {}): QuantitySpec {
  return {
    quantity, value: column, unit,
    uncertainty: { kind: 'asymmetric', plus: `${column}err1`, minus: `${column}err2` },
    limit: `${column}lim`,
    reference: { column: `${column}_reflink`, format: 'html_link' },
    ...more,
  }
}

// SIMBAD's magnitudes, its flux table: a row per object and band, each from the paper its
// bibcode names. Only these bands are harvested (FLUX_FILTERS in the SIMBAD ingest). A
// band's system varies with the paper (R and I may be Johnson's or Cousins', J, H and K
// 2MASS's or another survey's), so each band is one quantity, magnitude_<band>, and
// `basis` says whether the magnitude is Vega- or AB-based, as SIMBAD's `system` does. Many
// rows (2MASS's among them) have no system, and then no basis.
export const SIMBAD_BANDS = ['U', 'B', 'V', 'R', 'I', 'J', 'H', 'K'] as const
const SIMBAD_SYSTEMS: Record<string, string> = { V: 'Vega', A: 'AB' }

export function simbadSystem(row: Row): string | null {
  const system = text(row.system)
  return system === null ? null : SIMBAD_SYSTEMS[system] ?? system
}

const SIMBAD_FLUX: RecordTable = {
  table: 'simbad.flux',
  key: 'oidref',
  rows: 'all',
  rank: { column: 'filter', values: SIMBAD_BANDS },
  quantities: SIMBAD_BANDS.map((band): QuantitySpec => ({
    quantity: `magnitude_${band.toLowerCase()}`, value: 'flux', unit: 'mag',
    uncertainty: symmetric('flux_err'),
    basis: { columns: ['system'], text: simbadSystem },
    quality: 'qual', reference: { column: 'bibcode', format: 'bibcode' },
    when: { column: 'filter', in: [band] },
  })),
}

// SIMBAD's basic table. Its radial velocity and redshift are one measurement: rvz_type
// says which was measured ('v' a velocity, 'z' a redshift, 'c' a cz), and the other is
// derived from it. rvz_err is the error of the measured one, in its own units, although
// the column is documented in km/s: for 'z' and 'c' its median is about 1e-4.
const SIMBAD: RecordTable = {
  table: 'simbad.basic',
  key: 'oid',
  extra: ['ra', 'dec', 'coo_err_maj', 'coo_err_min', 'coo_err_angle', 'coo_qual', 'coo_bibcode'],
  quantities: [
    { quantity: 'classification', value: 'otype', unit: null },
    { quantity: 'parallax', value: 'plx_value', unit: 'mas', uncertainty: symmetric('plx_err'),
      quality: 'plx_qual', reference: { column: 'plx_bibcode', format: 'bibcode' } },
    ...(['ra', 'dec'] as const).map((axis): QuantitySpec => ({
      quantity: `proper_motion_${axis}`, value: axis === 'ra' ? 'pmra' : 'pmdec', unit: 'mas/yr',
      uncertainty: { kind: 'error_ellipse', major: 'pm_err_maj', minor: 'pm_err_min',
                     angle: 'pm_err_angle', unit: 'mas/yr' },
      quality: 'pm_qual', reference: { column: 'pm_bibcode', format: 'bibcode' },
    })),
    { quantity: 'radial_velocity', value: 'rvz_radvel', unit: 'km/s', uncertainty: symmetric('rvz_err'),
      quality: 'rvz_qual', reference: { column: 'rvz_bibcode', format: 'bibcode' },
      when: { column: 'rvz_type', in: ['v'] } },
    { quantity: 'redshift', value: 'rvz_redshift', unit: null, uncertainty: symmetric('rvz_err'),
      quality: 'rvz_qual', reference: { column: 'rvz_bibcode', format: 'bibcode' },
      when: { column: 'rvz_type', in: ['z', 'c'] } },
    { quantity: 'spectral_type', value: 'sp_type', unit: null, quality: 'sp_qual',
      reference: { column: 'sp_bibcode', format: 'bibcode' } },
    { quantity: 'morphological_type', value: 'morph_type', unit: null, quality: 'morph_qual',
      reference: { column: 'morph_bibcode', format: 'bibcode' } },
    // A galaxy's (or nebula's) apparent ellipse. SIMBAD publishes no errors for these, only
    // how many digits are significant, so no uncertainty is given. The basis is the
    // wavelength class the dimension was measured in ('O' optical, 'I' infrared...).
    ...([
      ['angular_size_major_axis', 'galdim_majaxis', 'arcmin'],
      ['angular_size_minor_axis', 'galdim_minaxis', 'arcmin'],
      ['angular_size_position_angle', 'galdim_angle', 'deg'],
    ] as const).map(([quantity, value, unit]): QuantitySpec => ({
      quantity, value, unit, basis: 'galdim_wavelength', quality: 'galdim_qual',
      reference: { column: 'galdim_bibcode', format: 'bibcode' },
    })),
  ],
  companions: [SIMBAD_FLUX],
}

// The archive's composite table: one row per planet, each parameter from the reference
// the archive picked for it. pl_bmassprov says whether the mass is a true mass, M sin i
// (a minimum mass) or estimated from a mass-radius relation.
const ARCHIVE_PLANET: RecordTable = {
  table: 'nea.pscomppars',
  key: 'pl_name',
  quantities: [
    archive('orbital_period', 'pl_orbper', 'd'),
    archive('semi_major_axis', 'pl_orbsmax', 'AU'),
    archive('eccentricity', 'pl_orbeccen', null),
    archive('inclination', 'pl_orbincl', 'deg'),
    archive('radius', 'pl_rade', 'R_earth'),
    archive('mass', 'pl_bmasse', 'M_earth',
            { basis: 'pl_bmassprov', when: { column: 'pl_bmassprov', notIn: ['Msini'] } }),
    archive('minimum_mass', 'pl_bmasse', 'M_earth',
            { basis: 'pl_bmassprov', when: { column: 'pl_bmassprov', in: ['Msini'] } }),
    archive('equilibrium_temperature', 'pl_eqt', 'K'),
    archive('insolation_flux', 'pl_insol', 'S_earth'),
    { quantity: 'discovery_method', value: 'discoverymethod', unit: null,
      reference: { column: 'disc_refname', format: 'html_link' } },
    { quantity: 'discovery_year', value: 'disc_year', unit: null,
      reference: { column: 'disc_refname', format: 'html_link' } },
    { quantity: 'discovery_facility', value: 'disc_facility', unit: null,
      reference: { column: 'disc_refname', format: 'html_link' } },
  ],
}

// A host's stellar parameters, from its first planet's row (the row identity sync
// records for the host).
const ARCHIVE_HOST: RecordTable = {
  table: 'nea.pscomppars',
  key: 'hostname',
  order: 'source_row',
  quantities: [
    archive('effective_temperature', 'st_teff', 'K'),
    archive('radius', 'st_rad', 'R_sun'),
    archive('mass', 'st_mass', 'M_sun'),
    archive('metallicity', 'st_met', 'dex', { basis: 'st_metratio' }),
    archive('log_luminosity', 'st_lum', 'log10(L_sun)'),
    archive('log_surface_gravity', 'st_logg', 'log10(cm/s^2)'),
    archive('age', 'st_age', 'Gyr'),
    archive('radial_velocity', 'st_radv', 'km/s'),
    archive('distance', 'sy_dist', 'pc'),
    { quantity: 'spectral_type', value: 'st_spectype', unit: null,
      reference: { column: 'st_spectype_reflink', format: 'html_link' } },
  ],
}

const CNS5: RecordTable = {
  table: 'cns5.stars',
  key: 'CNS5',
  quantities: [
    { quantity: 'parallax', value: 'plx', unit: 'mas', uncertainty: symmetric('e_plx'),
      reference: { column: 'r_plx', format: 'bibcode' } },
    { quantity: 'proper_motion_ra', value: 'pmRA', unit: 'mas/yr', uncertainty: symmetric('e_pmRA'),
      reference: { column: 'r_pmRA', format: 'bibcode' } },
    { quantity: 'proper_motion_dec', value: 'pmDE', unit: 'mas/yr', uncertainty: symmetric('e_pmDE'),
      reference: { column: 'r_pmRA', format: 'bibcode' } },
    { quantity: 'radial_velocity', value: 'RV', unit: 'km/s', uncertainty: symmetric('e_RV'),
      reference: { column: 'r_RV', format: 'bibcode' } },
    { quantity: 'magnitude_gaia_g', value: 'Gmag', unit: 'mag', uncertainty: symmetric('e_Gmag') },
    { quantity: 'magnitude_gaia_bp', value: 'BPmag', unit: 'mag', uncertainty: symmetric('e_BPmag') },
    { quantity: 'magnitude_gaia_rp', value: 'RPmag', unit: 'mag', uncertainty: symmetric('e_RPmag') },
    ...(['J', 'H', 'Ks'] as const).map((band): QuantitySpec => ({
      quantity: `magnitude_2mass_${band.toLowerCase()}`, value: `${band}mag`, unit: 'mag',
      uncertainty: symmetric(`e_${band}mag`), reference: { column: 'r_Jmag', format: 'bibcode' },
    })),
  ],
}

// GCNS: Gaia EDR3 astrometry for sources within 100 pc, with distances from the
// catalog's own probabilistic model (in kpc, as published).
const GCNS: RecordTable = {
  table: 'gcns.selected',
  key: 'GaiaEDR3',
  quantities: [
    { quantity: 'parallax', value: 'Plx', unit: 'mas', uncertainty: symmetric('e_Plx') },
    { quantity: 'proper_motion_ra', value: 'pmRA', unit: 'mas/yr', uncertainty: symmetric('e_pmRA') },
    { quantity: 'proper_motion_dec', value: 'pmDE', unit: 'mas/yr', uncertainty: symmetric('e_pmDE') },
    { quantity: 'radial_velocity', value: 'RV', unit: 'km/s', uncertainty: symmetric('e_RV') },
    { quantity: 'distance', value: 'Dist50', unit: 'kpc',
      uncertainty: { kind: 'percentiles', p16: 'Dist16', p84: 'Dist84' } },
    { quantity: 'magnitude_gaia_g', value: 'Gmag', unit: 'mag' },
    { quantity: 'ruwe', value: 'RUWE', unit: null },
  ],
}

// JMDC: angular diameters measured directly. A record is a star, keyed by the catalog's
// normalised name for it (ID1), and holds one row per published measurement, in the
// catalog's order. e_LDdiam is the error of both diameters. Method is a code (the ReadMe's
// note 4), written out in the basis with the band. The band is written loosely, and a bare
// number is a wavelength in microns (note 3). The 1930s rows have no bibcode, only dots.
const JMDC_METHODS: Record<number, string> = {
  1: 'optical interferometry',
  2: 'lunar occultation',
  3: 'intensity interferometry',
}

/** How a JMDC diameter was measured: 'optical interferometry, K', 'lunar occultation, 2.2 µm'. */
export function jmdcBasis(row: Row): string | null {
  const method = JMDC_METHODS[num(row.Method) ?? 0] ?? null
  const band = text(row.Band)
  const microns = band !== null && /^\d+(\.\d+)?(\s*-\s*\d+(\.\d+)?)?$/.test(band)
  return [method, microns ? `${band} µm` : band].filter((s) => s !== null).join(', ') || null
}

const JMDC: RecordTable = {
  table: 'jmdc.diameters',
  key: 'ID1',
  order: 'source_row',
  rows: 'all',
  quantities: ([
    ['angular_diameter_limb_darkened', 'LDdiam'],
    ['angular_diameter_uniform_disk', 'UDdiam'],
  ] as const).map(([quantity, value]): QuantitySpec => ({
    quantity, value, unit: 'mas', uncertainty: symmetric('e_LDdiam'),
    basis: { columns: ['Method', 'Band'], text: jmdcBasis }, note: 'Notes',
    reference: { column: 'BibCode', format: 'bibcode' },
  })),
}

// JSDC: angular diameters estimated from photometry, not measured. A record is a star, keyed
// by Name (SIMBAD's main identifier for the brightest, else HD, TYC, BD...). The diameter
// is a quantity of its own, so no client takes it for a measured one. Its basis names the
// spectral type the estimate assumed. LDDCHI says how far the estimates from different
// pairs of magnitudes disagree, and e_LDD includes 2% for the method's biases. JSDC's
// uniform disks are the same diameter converted per band, so they aren't listed.
export function jsdcBasis(row: Row): string | null {
  const sp = text(row.SpType)
  return sp ? `estimated from photometry, for spectral type ${sp}` : 'estimated from photometry'
}

const JSDC: RecordTable = {
  table: 'jsdc.stars',
  key: 'Name',
  quantities: [
    { quantity: 'angular_diameter_limb_darkened_estimated', value: 'LDD', unit: 'mas',
      uncertainty: symmetric('e_LDD'), basis: { columns: ['SpType'], text: jsdcBasis } },
    { quantity: 'angular_diameter_estimate_chi2', value: 'LDDCHI', unit: null },
  ],
}

// The literature compilation (ingest/curated/literature.toml): values for well-known stars
// copied by hand from papers, one row per value, each naming its quantity and unit, with
// the paper's bibcode. A record is a star, keyed by the SIMBAD identifier the file names it
// by, and holds every row with it, in the file's order. Errors are written as a symmetric
// `error`, or as two positive sides.
const LITERATURE: RecordTable = {
  table: 'literature.entries',
  key: 'star',
  order: 'source_row',
  rows: 'all',
  quantities: [{
    quantity: { column: 'quantity' }, value: 'value', unit: { column: 'unit' },
    uncertainty: { kind: 'either', error: 'error', plus: 'error_plus', minus: 'error_minus' },
    basis: 'basis', note: 'note', reference: { column: 'bibcode', format: 'bibcode' },
  }],
}

// The Solar System compilation (ingest/curated/solar_system.toml): the Sun's planets, which
// no other hosted catalog lists, with values copied by hand from papers, written as the
// literature compilation's are. A record is a body, keyed by its name. So far each planet's
// mean radius (`radius`), `equatorial_radius` and `polar_radius`, in km, from the IAU's
// working group on cartographic coordinates (Archinal et al. 2018).
const SOLAR_SYSTEM: RecordTable = {
  table: 'solar_system.entries',
  key: 'body',
  order: 'source_row',
  rows: 'all',
  quantities: [{
    quantity: { column: 'quantity' }, value: 'value', unit: { column: 'unit' },
    uncertainty: { kind: 'either', error: 'error', plus: 'error_plus', minus: 'error_minus' },
    basis: 'basis', note: 'note', reference: { column: 'bibcode', format: 'bibcode' },
  }],
}

// Hipparcos, the new reduction (van Leeuwen 2007): one row per star, keyed by HIP number.
// The astrometry is the re-reduction's, at epoch J1991.25; Hp, B-V and V-I are the 1997
// catalogue's, repeated: B-V in Johnson's system, V-I in Cousins'. The file has no null
// marker: a star with no color has zeros in B-V, its error and V-I together (1,143 rows),
// which hipparcosColorless tells apart from a measured color of zero. V-I has no error
// column.
export function hipparcosColorless(row: Row): boolean {
  return num(row['B-V']) === 0 && num(row['e_B-V']) === 0 && num(row['V-I']) === 0
}

const HIPPARCOS_COLORS = { columns: ['B-V', 'e_B-V', 'V-I'], test: hipparcosColorless }

const HIPPARCOS: RecordTable = {
  table: 'hipparcos.stars',
  key: 'HIP',
  quantities: [
    { quantity: 'parallax', value: 'Plx', unit: 'mas', uncertainty: symmetric('e_Plx') },
    { quantity: 'proper_motion_ra', value: 'pmRA', unit: 'mas/yr', uncertainty: symmetric('e_pmRA') },
    { quantity: 'proper_motion_dec', value: 'pmDE', unit: 'mas/yr', uncertainty: symmetric('e_pmDE') },
    { quantity: 'magnitude_hipparcos_hp', value: 'Hpmag', unit: 'mag', uncertainty: symmetric('e_Hpmag') },
    { quantity: 'color_johnson_b_v', value: 'B-V', unit: 'mag', uncertainty: symmetric('e_B-V'),
      placeholder: HIPPARCOS_COLORS },
    { quantity: 'color_cousins_v_i', value: 'V-I', unit: 'mag', placeholder: HIPPARCOS_COLORS },
  ],
}

const ARCHIVE_ID = 'nasa-exoplanet-archive'

/** The table and key to read a catalog record from, if its catalog has measurements. */
export function recordTable(catalog: string, recordKey: string): { spec: RecordTable; key: string } | null {
  switch (catalog) {
    case 'simbad': return { spec: SIMBAD, key: recordKey }
    case 'cns5': return { spec: CNS5, key: recordKey }
    case 'gcns': return { spec: GCNS, key: recordKey }
    case 'jmdc': return { spec: JMDC, key: recordKey }
    case 'jsdc': return { spec: JSDC, key: recordKey }
    case 'literature': return { spec: LITERATURE, key: recordKey }
    case 'hipparcos': return { spec: HIPPARCOS, key: recordKey }
    case 'solar-system': return { spec: SOLAR_SYSTEM, key: recordKey }
    case ARCHIVE_ID:
      if (recordKey.startsWith('planet:')) return { spec: ARCHIVE_PLANET, key: recordKey.slice(7) }
      if (recordKey.startsWith('host:')) return { spec: ARCHIVE_HOST, key: recordKey.slice(5) }
      return null
    default: return null
  }
}

/** Every catalog's record table (companions are read through their table), so tests can check them all. */
export const RECORD_TABLES: readonly RecordTable[] = [
  SIMBAD, ARCHIVE_PLANET, ARCHIVE_HOST, CNS5, GCNS, JMDC, JSDC, LITERATURE, SOLAR_SYSTEM, HIPPARCOS,
]

/** A record key as its catalog writes it (the archive's keys carry a planet:/host: prefix). */
export function recordLabel(catalog: string, recordKey: string): string {
  return catalog === ARCHIVE_ID ? recordKey.replace(/^(planet|host):/, '') : recordKey
}

export function columnsOf(spec: RecordTable): string[] {
  const columns = new Set(spec.extra)
  for (const q of spec.quantities) {
    columns.add(q.value)
    const u = q.uncertainty
    if (u?.kind === 'symmetric') columns.add(u.column)
    if (u?.kind === 'asymmetric') { columns.add(u.plus); columns.add(u.minus) }
    if (u?.kind === 'either') { columns.add(u.error); columns.add(u.plus); columns.add(u.minus) }
    if (typeof q.quantity === 'object') columns.add(q.quantity.column)
    if (q.unit !== null && typeof q.unit === 'object') columns.add(q.unit.column)
    if (u?.kind === 'error_ellipse') { columns.add(u.major); columns.add(u.minor); columns.add(u.angle) }
    if (u?.kind === 'percentiles') { columns.add(u.p16); columns.add(u.p84) }
    const basis = typeof q.basis === 'string' ? [q.basis] : q.basis?.columns ?? []
    for (const c of [q.limit, ...basis, q.quality, q.note, q.reference?.column, q.when?.column,
                     ...(q.placeholder?.columns ?? [])]) if (c) columns.add(c)
  }
  if (spec.rank) columns.add(spec.rank.column)
  return [...columns]
}

/** A record's rows: its one row, or every row when the catalog keeps several per record. */
export async function readRecord(sql: Sql, spec: RecordTable, key: string): Promise<Row[]> {
  const order = spec.order ? sql`order by ${sql(spec.order)}` : sql``
  const limit = spec.rows === 'all' ? sql`` : sql`limit 1`
  const rows = await sql<Row[]>`
    select ${sql(columnsOf(spec))} from ${sql(spec.table)}
    where ${sql(spec.key)} = ${key} ${order} ${limit}`
  return spec.rank ? inRankOrder(rows, spec.rank) : rows
}

/** The rows in the order of their values of `rank.column`, any other value last. */
export function inRankOrder(rows: Row[], rank: NonNullable<RecordTable['rank']>): Row[] {
  const place = (row: Row) => {
    const i = rank.values.indexOf(text(row[rank.column]) ?? '')
    return i < 0 ? rank.values.length : i
  }
  return [...rows].sort((a, b) => place(a) - place(b))
}

// PostgreSQL's undefined_table: a companion not loaded yet, as SIMBAD's magnitudes until
// the first harvest that brings them.
const UNDEFINED_TABLE = '42P01'

/** A record's rows in each of its companion tables. A companion with no table has none. */
export function readCompanions(sql: Sql, spec: RecordTable, key: string): Promise<{ spec: RecordTable; rows: Row[] }[]> {
  return Promise.all((spec.companions ?? []).map(async (companion) => ({
    spec: companion,
    rows: await readRecord(sql, companion, key).catch((err: unknown) => {
      if ((err as { code?: unknown } | null)?.code === UNDEFINED_TABLE) return []
      throw err
    }),
  })))
}

export function num(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export function text(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const s = value.trim()
  return s === '' ? null : s
}

function uncertainty(spec: UncertaintySpec | undefined, row: Row): Uncertainty | null {
  switch (spec?.kind) {
    case 'symmetric': {
      const value = num(row[spec.column])
      return value === null ? null : { kind: 'symmetric', value }
    }
    case 'asymmetric': {
      const plus = num(row[spec.plus]), minus = num(row[spec.minus])
      return plus === null && minus === null ? null : { kind: 'asymmetric', plus, minus }
    }
    case 'error_ellipse': {
      const major = num(row[spec.major]), minor = num(row[spec.minor]), angle = num(row[spec.angle])
      return major === null && minor === null ? null
        : { kind: 'error_ellipse', major, minor, angle_deg: angle, unit: spec.unit }
    }
    case 'percentiles': {
      const p16 = num(row[spec.p16]), p84 = num(row[spec.p84])
      return p16 === null && p84 === null ? null : { kind: 'percentiles', p16, p84 }
    }
    case 'either': {
      const error = num(row[spec.error])
      if (error !== null) return { kind: 'symmetric', value: error }
      const plus = num(row[spec.plus]), minus = num(row[spec.minus])
      // Written as two positive sides; the API gives the lower side as a negative offset.
      return plus === null && minus === null ? null
        : { kind: 'asymmetric', plus, minus: minus === null ? null : -minus }
    }
    default:
      return null
  }
}

// The only catalog publishing HTML links; some are relative to its site.
const ARCHIVE_SITE = 'https://exoplanetarchive.ipac.caltech.edu/'

export function reference(row: Row, spec: QuantitySpec['reference']): Reference | undefined {
  if (!spec) return undefined
  const value = text(row[spec.column])
  return spec.format === 'bibcode' ? bibcodeReference(value) : htmlLinkReference(value, ARCHIVE_SITE)
}

/** Every quantity the row has a value for. A missing value is left out, never zeroed. */
export function measurementsFrom(spec: RecordTable, row: Row, source: Source): Measurement[] {
  const result: Measurement[] = []
  for (const q of spec.quantities) {
    if (q.when) {
      const v = text(row[q.when.column])
      if (q.when.in && (v === null || !q.when.in.includes(v))) continue
      if (q.when.notIn && v !== null && q.when.notIn.includes(v)) continue
    }
    if (q.placeholder?.test(row)) continue
    const raw = row[q.value]
    const value = typeof raw === 'string' ? text(raw) : num(raw)
    if (value === null) continue
    const flag = q.limit ? num(row[q.limit]) : null
    const basis = typeof q.basis === 'string' ? text(row[q.basis]) : q.basis ? q.basis.text(row) : null
    const quality = q.quality ? text(row[q.quality]) : null
    const note = q.note ? text(row[q.note]) : null
    const ref = reference(row, q.reference)
    const quantity = typeof q.quantity === 'string' ? q.quantity : text(row[q.quantity.column])
    if (quantity === null) continue
    const unit = q.unit === null || typeof q.unit === 'string' ? q.unit : text(row[q.unit.column])
    result.push({
      quantity,
      value,
      unit,
      uncertainty: uncertainty(q.uncertainty, row),
      ...(flag === 1 && { limit: 'upper' as const }),
      ...(flag === -1 && { limit: 'lower' as const }),
      ...(basis && { basis }),
      ...(quality && { quality }),
      ...(note && { note }),
      ...(ref && { reference: ref }),
      source,
    })
  }
  return result
}
