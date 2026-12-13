// GET /api/v1/stars/all
//
// Every star in the nearby-stars table at once (about 332,000), as an Apache Arrow IPC
// stream: the values a 3D map or a bulk match needs, one row per star, in compact types.
// GET /stars and GET /sky/nearby give each star's values in full, a page at a time; the
// whole table that way is 333 pages and about 380 MB of JSON. This is about 25 MB. The
// neighborhood app's "All" option draws it.
//
// It is read 50,000 rows at a time, each read becoming one record batch of the stream, so
// the Worker never holds every row as an object. The response cache (cache.ts) keeps the
// stream like any other answer, so the table is read once per location per data change.
import { z } from '@hono/zod-openapi'
import {
  Dictionary, Field, Float32, Int32, Int64, Int8, RecordBatch, Schema, Struct, Table, Uint8, Utf8, makeData,
  makeVector, tableToIPC, type Data, type DataType, type Vector,
} from 'apache-arrow'
import type { Sql } from '../db.ts'
import { ABSOLUTE_G_MAG, ABSOLUTE_G_MAG_FROM_HIP, BP_RP, hostStarsCte } from './nearby.ts'
import { catalogInfo } from './objects.ts'
import { apiRoute, createRouter } from './router.ts'
import { InvalidRequestSchema, commonErrors, json } from './schemas.ts'

/** The media type of an Arrow IPC stream (IANA, vnd.apache.arrow.stream). */
export const ARROW_STREAM = 'application/vnd.apache.arrow.stream'

/** Rows read at a time, and written as one record batch. */
const BATCH_ROWS = 50_000

/** The catalogs the table's rows come from, as `catalog` names them. */
const CATALOGS = ['cns5', 'gcns'] as const

/** Each column: its name, type, whether it may be null, and its unit and description, as the stream's field metadata. */
const COLUMNS = [
  ['catalog', 'cns5 or gcns: the catalog of the row (`source.catalog` in GET /stars).', null],
  ['record', 'The row in that catalog (`source.record`): the CNS5 id, or the Gaia DR3 source_id for GCNS. '
    + 'With `catalog`, it identifies the star across routes.', null],
  ['x', 'Heliocentric ICRS cartesian position, toward RA 0, Dec 0, from `1000 / parallax`.', 'pc'],
  ['y', 'Toward RA 90 deg, Dec 0.', 'pc'],
  ['z', 'Toward the north celestial pole.', 'pc'],
  ['bp_rp', 'Derived BP - RP, as `photometry.bp_rp`. Null without BP or RP.', 'mag'],
  ['absolute_g_mag', 'Derived absolute G, `G + 5 log10(parallax / mas) - 10`, as `photometry.absolute_g_mag`. '
    + 'Null without G (stars too bright for Gaia, which mostly have `absolute_g_mag_from_hip`, and the Sun).', 'mag'],
  ['parallax_over_error', 'Derived parallax / sigma_parallax. Below 5, `1000 / parallax` is biased. Null for the Sun.', null],
  ['planet_count', 'Planets the NASA Exoplanet Archive lists for the star.', null],
  ['gj', 'Gliese-Jahreiss number (CNS5 rows), as `designations.gj`.', null],
  ['component', 'Component letter of the GJ designation (CNS5 rows).', null],
  ['hip', 'Hipparcos number (CNS5 rows).', null],
  ['name', "The canonical name of the star's Arcosmos object, as `object.canonical_name` in GET /stars: a "
    + "proper name where one is known (SIMBAD's), else a designation. Null where identity sync has linked none.", null],
  ['g_rp_from_hip', "CNS5's G - RP from Hipparcos, as `photometry.g_rp_from_hip`: the color of the bright stars "
    + 'that have no Gaia BP or RP. Not interchangeable with `bp_rp`. Null on every other row.', 'mag'],
  ['absolute_g_mag_from_hip', "Derived absolute G from CNS5's G from Hipparcos, as "
    + '`photometry.absolute_g_mag_from_hip`, for the stars that have no Gaia G. Null on every other row.', 'mag'],
] as const

const DESCRIPTION = [
  'Every star in the nearby-stars table at once: CNS5 inside 25 pc of the Sun and GCNS beyond it, about 332,000 '
    + 'rows, the Sun included. It answers an Apache Arrow IPC stream (`' + ARROW_STREAM + '`), which pyarrow, '
    + 'polars, DuckDB and Arrow\'s JavaScript library read directly, for instance '
    + '`pyarrow.ipc.open_stream(response.content).read_all()`. It takes no parameters.',
  '**What it is for.** Drawing or indexing the whole table, such as a 3D map of every nearby star, which in '
    + '`GET /stars` would take 333 pages. Positions, colors and magnitudes are float32, about seven significant '
    + 'digits: positions to about 1e-5 pc. Each star\'s values as published, with their uncertainties, are in '
    + '`GET /stars` and `GET /sky/nearby`; `catalog` and `record` find its row there or in '
    + '`GET /catalogs/{id}/records/{key}`.',
  '**Columns**, in order, each documented in its field metadata (`unit`, `description`):\n'
    + COLUMNS.map(([name, description, unit]) => `- \`${name}\`${unit ? ` (${unit})` : ''}: ${description}`).join('\n'),
  '**Metadata.** The stream\'s schema metadata holds `api_version`, `generated_at`, and `catalogs`: the catalogs and '
    + 'releases the rows come from, with their licenses and citations, as JSON, as `metadata.catalogs` elsewhere.',
  '**Order.** By catalog (`cns5` first) and row, as `GET /stars` breaks ties. Rows come in record batches of up to '
    + `${BATCH_ROWS.toLocaleString('en-US')}.`,
  '**Coverage.** As `GET /stars`: GCNS selected its stars by a probabilistic distance within 100 pc, so '
    + '`1000 / parallax` reaches about 125 pc for some. Neither catalog is complete for the faintest objects.',
].join('\n\n')

export const allStarsRoute = apiRoute({
  method: 'get',
  path: '/stars/all',
  operationId: 'allStars',
  tags: ['Stars'],
  summary: 'Every nearby star, as Apache Arrow',
  description: DESCRIPTION,
  responses: {
    200: {
      content: { [ARROW_STREAM]: { schema: z.string().openapi({ format: 'binary' }) } },
      description: 'Every star in the table, as an Arrow IPC stream.',
    },
    400: json(InvalidRequestSchema, 'A query parameter was given: the route takes none.'),
    ...commonErrors,
  },
})

interface Row {
  source_catalog_id: (typeof CATALOGS)[number]
  source_row: number
  record: string
  x_pc: number
  y_pc: number
  z_pc: number
  bp_rp: number | null
  absolute_g_mag: number | null
  parallax_over_error: number | null
  gj: string | null
  component: string | null
  hip: number | null
  name: string | null
  g_rp_from_hip: number | null
  absolute_g_mag_from_hip: number | null
}

/** A float32 column, nulls in its validity bitmap. */
function float32(rows: Row[], value: (row: Row) => number | null): Data<Float32> {
  const data = new Float32Array(rows.length)
  const valid = new Uint8Array((rows.length + 7) >> 3)
  let nulls = 0
  rows.forEach((row, i) => {
    const v = value(row)
    if (v === null) nulls++
    else {
      data[i] = v
      valid[i >> 3] |= 1 << (i & 7)
    }
  })
  return makeData({ type: new Float32(), length: rows.length, nullCount: nulls, data, nullBitmap: nulls ? valid : undefined })
}

/**
 * A UTF-8 column, nulls in its validity bitmap. Written by hand: Arrow's builders
 * (vectorFromArray) generate code with `new Function`, which Workers forbid. Tests don't
 * catch that, since the test runtime allows it.
 */
export function utf8(values: readonly (string | null)[]): Data<Utf8> {
  const encoder = new TextEncoder()
  const offsets = new Int32Array(values.length + 1)
  const valid = new Uint8Array((values.length + 7) >> 3)
  const parts: Uint8Array[] = []
  let length = 0
  let nulls = 0
  values.forEach((value, i) => {
    if (value === null) nulls++
    else {
      const bytes = encoder.encode(value)
      parts.push(bytes)
      length += bytes.length
      valid[i >> 3] |= 1 << (i & 7)
    }
    offsets[i + 1] = length
  })
  const data = new Uint8Array(length)
  let at = 0
  for (const part of parts) {
    data.set(part, at)
    at += part.length
  }
  return makeData({
    type: new Utf8(), length: values.length, nullCount: nulls, nullBitmap: nulls ? valid : undefined, valueOffsets: offsets, data,
  })
}

/** The stream's schema: COLUMNS' types, with each one's unit and description. */
function schemaOf(catalogType: Dictionary<Utf8, Int8>, metadata: Map<string, string>) {
  const types: Record<(typeof COLUMNS)[number][0], [DataType, boolean]> = {
    catalog: [catalogType, false],
    record: [new Int64(), false],
    x: [new Float32(), false],
    y: [new Float32(), false],
    z: [new Float32(), false],
    bp_rp: [new Float32(), true],
    absolute_g_mag: [new Float32(), true],
    parallax_over_error: [new Float32(), true],
    planet_count: [new Uint8(), false],
    gj: [new Utf8(), true],
    component: [new Utf8(), true],
    hip: [new Int32(), true],
    name: [new Utf8(), true],
    g_rp_from_hip: [new Float32(), true],
    absolute_g_mag_from_hip: [new Float32(), true],
  }
  const fields = COLUMNS.map(([name, description, unit]) => {
    const [type, nullable] = types[name]
    const meta = new Map([['description', description], ...(unit ? [['unit', unit] as [string, string]] : [])])
    return new Field(name, type, nullable, meta)
  })
  return new Schema(fields, metadata)
}

/** One record batch of rows, in COLUMNS' order. */
function batchOf(
  schema: Schema, catalogType: Dictionary<Utf8, Int8>, catalogNames: Vector<Utf8>, planets: Map<string, number>, rows: Row[],
) {
  const n = rows.length
  const codes = Int8Array.from(rows, (r) => CATALOGS.indexOf(r.source_catalog_id))
  const hip = new Int32Array(n)
  const hipValid = new Uint8Array((n + 7) >> 3)
  let hipNulls = 0
  rows.forEach((r, i) => {
    if (r.hip === null) hipNulls++
    else {
      hip[i] = r.hip
      hipValid[i >> 3] |= 1 << (i & 7)
    }
  })
  const children = [
    makeData({ type: catalogType, length: n, nullCount: 0, data: codes, dictionary: catalogNames }),
    makeData({ type: new Int64(), length: n, nullCount: 0, data: BigInt64Array.from(rows, (r) => BigInt(r.record)) }),
    float32(rows, (r) => r.x_pc),
    float32(rows, (r) => r.y_pc),
    float32(rows, (r) => r.z_pc),
    float32(rows, (r) => r.bp_rp),
    float32(rows, (r) => r.absolute_g_mag),
    float32(rows, (r) => r.parallax_over_error),
    makeData({ type: new Uint8(), length: n, nullCount: 0, data: Uint8Array.from(rows, (r) => Math.min(255, planets.get(`${r.source_catalog_id}:${r.source_row}`) ?? 0)) }),
    utf8(rows.map((r) => r.gj)),
    utf8(rows.map((r) => r.component)),
    makeData({ type: new Int32(), length: n, nullCount: hipNulls, data: hip, nullBitmap: hipNulls ? hipValid : undefined }),
    utf8(rows.map((r) => r.name)),
    float32(rows, (r) => r.g_rp_from_hip),
    float32(rows, (r) => r.absolute_g_mag_from_hip),
  ]
  return new RecordBatch(schema, makeData({ type: new Struct(schema.fields), length: n, nullCount: 0, children }))
}

/**
 * The planet count of each star that has planets, by catalog and row: about a thousand. Read
 * apart from the rows: joined to a batch, the planner takes the keyset range for one row and
 * scans these once per star.
 */
async function planetCounts(sql: Sql) {
  const rows = await sql<{ source_catalog_id: string; source_row: number; planets: number }[]>`
    with ${hostStarsCte(sql)}
    select hs.source_catalog_id, hs.source_row, hs.planets
    from host_stars hs
    join nearby.stars n on n.catalog_release_id = hs.catalog_release_id
                       and n.source_catalog_id = hs.source_catalog_id and n.source_row = hs.source_row`
  return new Map(rows.map((r) => [`${r.source_catalog_id}:${r.source_row}`, r.planets]))
}

/** The rows after (catalog, row), in order, at most BATCH_ROWS of them. */
function readRows(sql: Sql, after: [string, number]) {
  return sql<Row[]>`
    select n.source_catalog_id, n.source_row,
           (case when n.source_catalog_id = 'cns5' then n.cns5_id::bigint else n.gaia_dr3_source_id end)::text as record,
           n.x_pc, n.y_pc, n.z_pc, ${BP_RP(sql)} as bp_rp, ${ABSOLUTE_G_MAG(sql)} as absolute_g_mag,
           n.parallax_mas / nullif(n.parallax_error_mas, 0) as parallax_over_error,
           n.gj, n.component, n.hip, obj.canonical_name as name,
           n.g_rp_from_hip, ${ABSOLUTE_G_MAG_FROM_HIP(sql)} as absolute_g_mag_from_hip
    from nearby.stars n
    -- The name identity sync copied beside the star's best link (db/migrations/0015), as
    -- bestObjectJoin in nearby.ts picks the object: here one small index probe per star.
    left join lateral (
      select so.canonical_name
      from nearby.star_objects so
      where so.catalog_release_id = n.catalog_release_id
        and so.source_catalog_id = n.source_catalog_id and so.source_row = n.source_row
      order by so.rank, so.object_id
      limit 1
    ) obj on true
    where (n.source_catalog_id, n.source_row) > (${after[0]}::text, ${after[1]}::int)
    order by n.source_catalog_id, n.source_row
    limit ${BATCH_ROWS}`
}

/** Every star in the table, as the bytes of an Arrow IPC stream. */
export async function allStars(sql: Sql): Promise<Uint8Array> {
  const [catalogs, planets] = await Promise.all([
    // Names come from identity sync, which takes proper names from SIMBAD.
    catalogInfo(sql, ['nearby-stars', ...CATALOGS, 'nasa-exoplanet-archive', 'simbad']),
    planetCounts(sql),
  ])
  // One dictionary type and one set of names for every batch, so the stream carries one dictionary.
  const catalogType = new Dictionary(new Utf8(), new Int8())
  const catalogNames = makeVector(utf8(CATALOGS))
  const schema = schemaOf(catalogType, new Map([
    ['api_version', 'v1'],
    ['generated_at', new Date().toISOString()],
    ['catalogs', JSON.stringify(catalogs)],
  ]))

  const batches: RecordBatch[] = []
  let after: [string, number] = ['', -1]
  for (;;) {
    const rows = await readRows(sql, after)
    if (rows.length === 0) break
    batches.push(batchOf(schema, catalogType, catalogNames, planets, rows))
    const last = rows[rows.length - 1]
    after = [last.source_catalog_id, last.source_row]
    if (rows.length < BATCH_ROWS) break
  }
  return tableToIPC(new Table(schema, batches), 'stream')
}

export const allStarsRouter = createRouter()
  .openapi(allStarsRoute, async (c) => {
    const bytes = await allStars(c.var.db())
    // tableToIPC types its bytes over any buffer; they are an ordinary ArrayBuffer's.
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': ARROW_STREAM })
  })
