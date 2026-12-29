// GET /api/v1/exoplanets/all
//
// Every planet of the NASA Exoplanet Archive's composite table at once (about 6,500), as an
// Apache Arrow IPC stream: the values a chart of every planet needs, such as starlight
// against its star's temperature for the habitable zone, one row per planet. GET /exoplanets
// gives the same planets with every measurement in full, a page at a time; this is one
// request the response cache keeps until the archive's next monthly refresh.
//
// Values are the archive's doubles, as published: float64, never rounded. Each quantity
// comes with its published errors, its limit flag and whether the archive calculated it
// itself, so a chart can tell a limit or a calculated value from a measurement. The host's
// derived distance follows, as GET /exoplanets gives it (hostDistances). Columns are
// written with makeData, never Arrow's builders, which Workers forbid (see stars-all.ts).
import { z } from '@hono/zod-openapi'
import {
  Bool, Dictionary, Field, Float64, Int16, Int8, RecordBatch, Schema, Struct, Table, Utf8, makeData, makeVector,
  tableToIPC, type Data, type DataType,
} from 'apache-arrow'
import type { Sql } from '../db.ts'
import { hostDistances } from './distances.ts'
import { DISCOVERY_METHODS, MASS_BASES } from './exoplanets-schemas.ts'
import { recordTable } from './measurements.ts'
import { catalogInfo } from './objects.ts'
import { apiRoute, createRouter } from './router.ts'
import { InvalidRequestSchema, commonErrors, json, type DerivedValue } from './schemas.ts'
import { ARROW_STREAM, utf8 } from './stars-all.ts'

const ARCHIVE_ID = 'nasa-exoplanet-archive'

/** The composite table's view, as GET /exoplanets reads it. */
const TABLE = recordTable(ARCHIVE_ID, 'planet:')!.spec.table

/**
 * The quantities, each the archive column it reads and its unit. Each becomes five columns:
 * the value, `_error_plus` and `_error_minus` as published, `_limit`, and `_calculated`.
 */
const QUANTITIES = [
  ['insolation_flux', 'pl_insol', 'S_earth', 'Starlight the planet receives, relative to what Earth receives from the Sun.'],
  ['host_effective_temperature', 'st_teff', 'K', "The host star's effective temperature."],
  ['host_log_luminosity', 'st_lum', 'log10(L_sun)', "The host star's luminosity, as log10 of the Sun's."],
  ['semi_major_axis', 'pl_orbsmax', 'AU', "The orbit's semi-major axis."],
  ['eccentricity', 'pl_orbeccen', null, "The orbit's eccentricity."],
  ['orbital_period', 'pl_orbper', 'd', 'The orbital period.'],
  ['radius', 'pl_rade', 'R_earth', "The planet's radius."],
  ['mass', 'pl_bmasse', 'M_earth', "The planet's mass, of the kind `mass_basis` gives."],
  ['equilibrium_temperature', 'pl_eqt', 'K', "The planet's equilibrium temperature."],
  ['distance', 'sy_dist', 'pc', "The system's distance from the Sun."],
] as const

type QuantityName = (typeof QUANTITIES)[number][0]

/** How the archive marks a value it calculated itself (its reference links to pscp_calc.html). */
const CALCULATED_REFERENCE = '%refstr=CALCULATED_VALUE%'

const LIMITS = ['upper', 'lower'] as const
const MASS_BASIS_NAMES = Object.keys(MASS_BASES) as (keyof typeof MASS_BASES)[]
const DISCOVERY_METHOD_NAMES = Object.keys(DISCOVERY_METHODS) as (keyof typeof DISCOVERY_METHODS)[]

/** Each column: its name, its unit, and its description, as the stream's field metadata. */
const COLUMNS: [name: string, unit: string | null, description: string][] = [
  ['id', null, "The planet's Arcosmos object id, as `object.id` in GET /exoplanets. Null where identity sync has "
    + 'linked none.'],
  ['name', null, "The archive's name for the planet (`pl_name`), as `name` in GET /exoplanets and the record key of "
    + '`GET /catalogs/nasa-exoplanet-archive/records/{key}`.'],
  ['host_id', null, "The host star's Arcosmos object id, as `host.object.id` in GET /exoplanets. Null where none is "
    + 'linked.'],
  ['host_name', null, "The archive's name for the host (`hostname`)."],
  ...QUANTITIES.flatMap(([name, column, unit, description]): [string, string | null, string][] => [
    [name, unit, `${description} The archive's \`${column}\`, as published. Null where it gives none.`],
    [`${name}_error_plus`, unit, `The upper error (>= 0), as published (\`${column}err1\`). Null where none is given.`],
    [`${name}_error_minus`, unit, `The lower error (<= 0), as published (\`${column}err2\`). Null where none is given.`],
    [`${name}_limit`, null, '`upper` or `lower` when the value is a limit rather than a measurement '
      + `(\`${column}lim\`), else null.`],
    [`${name}_calculated`, null, 'True when the archive calculated the value itself rather than taking it from a '
      + 'paper (its reference is "Calculated Value"), false otherwise, null where there is no value.'],
  ]),
  ['mass_basis', null, `What \`mass\` is, as \`mass_basis\` in GET /exoplanets: ${MASS_BASIS_NAMES.map((b) => `\`${b}\``).join(', ')}. `
    + 'Null where there is no mass.'],
  ['discovery_method', null, 'How the planet was found, as `discovery_method` in GET /exoplanets. Null where the '
    + 'archive gives none.'],
  ['discovery_year', null, 'The year the discovery was published.'],
  ['host_distance', 'pc', "The host's distance from the Sun, derived: `host_distance.value` in GET /exoplanets, whose "
    + 'description says how it is chosen and when the host\'s own page may differ. Use it rather than `distance` to find the '
    + 'planets near the Sun. Null where none is known.'],
  ['host_distance_uncertainty', 'pc', 'One sigma of `host_distance`, to first order. Null where its input has no error.'],
  ['host_distance_method', null, 'How `host_distance` was computed: `parallax`, or `published_distance` where no catalog '
    + 'gives a usable parallax. More may be added.'],
  ['host_distance_catalog', null, 'The catalog `host_distance` came from, by its id in GET /catalogs: '
    + '`nasa-exoplanet-archive` where it is the archive\'s own `distance`.'],
]

const DESCRIPTION = [
  'Every planet in the NASA Exoplanet Archive\'s composite table at once, about 6,500 rows, as an Apache Arrow IPC '
    + `stream (\`${ARROW_STREAM}\`), which pyarrow, polars, DuckDB and Arrow's JavaScript library read directly, for `
    + 'instance `pyarrow.ipc.open_stream(response.content).read_all()`. It takes no parameters.',
  '**What it is for.** Charting or matching every planet at once, such as each planet\'s starlight against its '
    + 'star\'s temperature for the habitable zone, which in `GET /exoplanets` would take 14 pages. Each value is '
    + 'the composite table\'s, a float64 as published, with its errors, limit flag and whether the archive '
    + 'calculated it. The composite table takes each value from the paper the archive chose for it, so one '
    + 'planet\'s values can come from different papers: `GET /objects/{identifier}/solutions` lists every '
    + 'published set.',
  '**Columns**, in order, each documented in its field metadata (`unit`, `description`):\n'
    + COLUMNS.map(([name, unit, description]) => `- \`${name}\`${unit ? ` (${unit})` : ''}: ${description}`).join('\n'),
  '**Metadata.** The stream\'s schema metadata holds `api_version`, `generated_at`, and `catalogs`: the release, license '
    + 'and citation of the archive and of each catalog a `host_distance` came from, as JSON, as `metadata.catalogs` elsewhere.',
  '**Order.** By `name`, byte by byte, as `GET /exoplanets?sort=name` orders it. One record batch.',
].join('\n\n')

export const allExoplanetsRoute = apiRoute({
  method: 'get',
  path: '/exoplanets/all',
  operationId: 'allExoplanets',
  tags: ['Exoplanets'],
  summary: 'Every exoplanet, as Apache Arrow',
  description: DESCRIPTION,
  responses: {
    200: {
      content: { [ARROW_STREAM]: { schema: z.string().openapi({ format: 'binary' }) } },
      description: 'Every planet in the composite table, as an Arrow IPC stream.',
    },
    400: json(InvalidRequestSchema, 'A query parameter was given: the route takes none.'),
    ...commonErrors,
  },
})

type Row = {
  pl_name: string
  hostname: string | null
  planet_id: string | null
  host_id: string | null
  pl_bmassprov: string | null
  discoverymethod: string | null
  disc_year: number | null
} & {
  [K in `${QuantityName}${'' | '_error_plus' | '_error_minus'}`]: number | null
} & {
  [K in `${QuantityName}_limit`]: number | null
} & {
  [K in `${QuantityName}_calculated`]: boolean | null
}

/** A validity bitmap for `present`, and how many rows it leaves null. */
function validity(n: number, present: (i: number) => boolean) {
  const bitmap = new Uint8Array((n + 7) >> 3)
  let nulls = 0
  for (let i = 0; i < n; i++) {
    if (present(i)) bitmap[i >> 3] |= 1 << (i & 7)
    else nulls++
  }
  return { nullCount: nulls, nullBitmap: nulls ? bitmap : undefined }
}

/** A float64 column, nulls in its validity bitmap. */
function float64(values: readonly (number | null)[]): Data<Float64> {
  const data = Float64Array.from(values, (v) => v ?? 0)
  return makeData({ type: new Float64(), length: values.length, data, ...validity(values.length, (i) => values[i] !== null) })
}

/** A boolean column, bit-packed, nulls in its validity bitmap. */
function bool(values: readonly (boolean | null)[]): Data<Bool> {
  const data = new Uint8Array((values.length + 7) >> 3)
  values.forEach((v, i) => { if (v) data[i >> 3] |= 1 << (i & 7) })
  return makeData({ type: new Bool(), length: values.length, data, ...validity(values.length, (i) => values[i] !== null) })
}

/**
 * A dictionary-encoded text column over `names`, null where a value isn't one of them. Each
 * column has a dictionary type of its own, so each carries its own dictionary id.
 */
function dictionary(names: readonly string[], values: readonly (string | null)[]): [DataType, Data] {
  const type = new Dictionary(new Utf8(), new Int8())
  const codes = values.map((v) => (v === null ? -1 : names.indexOf(v)))
  return [type, makeData({
    type, length: values.length, data: Int8Array.from(codes, (c) => Math.max(c, 0)),
    dictionary: makeVector(utf8(names)), ...validity(values.length, (i) => codes[i] >= 0),
  })]
}

/** The values of a column whose set the data decides, in alphabetical order. */
const distinct = (values: readonly (string | null)[]) => [...new Set(values.filter((v) => v !== null))].sort()

const MASS_BASIS_OF = new Map(Object.entries(MASS_BASES).flatMap(([basis, provs]) => provs.map((p) => [p as string, basis])))
const DISCOVERY_METHOD_OF = new Map(Object.entries(DISCOVERY_METHODS).map(([key, archive]) => [archive as string, key]))

/** The stream's one record batch, in COLUMNS' order. */
function tableOf(rows: Row[], hosts: Map<string, DerivedValue | null>, metadata: Map<string, string>) {
  const n = rows.length
  const distances = rows.map((r) => (r.hostname === null ? null : hosts.get(r.hostname)) ?? null)
  const catalogs = distances.map((d) => d?.inputs[0].source.catalog ?? null)
  const methods = distances.map((d) => d?.method ?? null)
  const columns: [DataType, Data][] = [
    [new Utf8(), utf8(rows.map((r) => r.planet_id))],
    [new Utf8(), utf8(rows.map((r) => r.pl_name))],
    [new Utf8(), utf8(rows.map((r) => r.host_id))],
    [new Utf8(), utf8(rows.map((r) => r.hostname))],
    ...QUANTITIES.flatMap(([name]): [DataType, Data][] => [
      [new Float64(), float64(rows.map((r) => r[name]))],
      [new Float64(), float64(rows.map((r) => r[`${name}_error_plus`]))],
      [new Float64(), float64(rows.map((r) => r[`${name}_error_minus`]))],
      dictionary(LIMITS, rows.map((r) => {
        const flag = r[`${name}_limit`]
        return r[name] === null ? null : flag === 1 ? 'upper' : flag === -1 ? 'lower' : null
      })),
      [new Bool(), bool(rows.map((r) => (r[name] === null ? null : r[`${name}_calculated`] === true)))],
    ]),
    dictionary(MASS_BASIS_NAMES, rows.map((r) => (r.mass === null ? null : MASS_BASIS_OF.get(r.pl_bmassprov ?? '') ?? null))),
    dictionary(DISCOVERY_METHOD_NAMES, rows.map((r) => DISCOVERY_METHOD_OF.get(r.discoverymethod ?? '') ?? null)),
    [new Int16(), makeData({
      type: new Int16(), length: n, data: Int16Array.from(rows, (r) => r.disc_year ?? 0),
      ...validity(n, (i) => rows[i].disc_year !== null),
    })],
    [new Float64(), float64(distances.map((d) => d?.value ?? null))],
    [new Float64(), float64(distances.map((d) => d?.uncertainty?.value ?? null))],
    dictionary(distinct(methods), methods),
    dictionary(distinct(catalogs), catalogs),
  ]
  const fields = COLUMNS.map(([name, unit, description], i) => {
    const meta = new Map([['description', description], ...(unit ? [['unit', unit] as [string, string]] : [])])
    return new Field(name, columns[i][0], name !== 'name', meta)
  })
  const schema = new Schema(fields, metadata)
  const batch = new RecordBatch(schema, makeData({
    type: new Struct(schema.fields), length: n, nullCount: 0, children: columns.map(([, data]) => data),
  }))
  return new Table(schema, [batch])
}

/** Every planet, with its object's id and its host's, in name order. */
function readRows(sql: Sql) {
  const quantities = QUANTITIES.map(([name, column]) => sql`
    ${sql(column)} as ${sql(name)},
    ${sql(`${column}err1`)} as ${sql(`${name}_error_plus`)},
    ${sql(`${column}err2`)} as ${sql(`${name}_error_minus`)},
    ${sql(`${column}lim`)} as ${sql(`${name}_limit`)},
    coalesce(${sql(`${column}_reflink`)}, '') like ${CALCULATED_REFERENCE} as ${sql(`${name}_calculated`)}`)
  return sql<Row[]>`
    select p.pl_name, p.hostname, p.pl_bmassprov, p.discoverymethod, p.disc_year,
           ${sql`,`.join(quantities)},
           planet.id as planet_id, host.id as host_id
    from ${sql(TABLE)} p
    -- The planet's object, and the star it orbits, as GET /exoplanets finds them.
    left join lateral (
      select r.object_id as linked_id, coalesce(m.merged_into, m.id) as id
      from object_catalog_records r
      join astronomical_objects m on m.id = r.object_id
      where r.catalog_id = ${ARCHIVE_ID} and r.record_key = 'planet:' || p.pl_name
    ) planet on true
    left join lateral (
      select coalesce(m.merged_into, m.id) as id
      from object_relations x
      join astronomical_objects m on m.id = x.related_object_id
      where x.object_id in (planet.linked_id, planet.id) and x.relation = 'orbits'
      order by x.confidence desc, coalesce(m.merged_into, m.id)
      limit 1
    ) host on true
    order by p.pl_name collate "C"`
}

/** Every planet in the composite table, as the bytes of an Arrow IPC stream. */
export async function allExoplanets(sql: Sql): Promise<Uint8Array> {
  const [rows, hosts] = await Promise.all([readRows(sql), hostDistances(sql)])
  const catalogs = await catalogInfo(sql, [
    ARCHIVE_ID, ...[...hosts.values()].flatMap((d) => d?.inputs.map((m) => m.source.catalog) ?? []),
  ])
  const table = tableOf(rows, hosts, new Map([
    ['api_version', 'v1'],
    ['generated_at', new Date().toISOString()],
    ['catalogs', JSON.stringify(catalogs)],
  ]))
  return tableToIPC(table, 'stream')
}

export const allExoplanetsRouter = createRouter()
  .openapi(allExoplanetsRoute, async (c) => {
    const bytes = await allExoplanets(c.var.db())
    // tableToIPC types its bytes over any buffer; they are an ordinary ArrayBuffer's.
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': ARROW_STREAM })
  })
