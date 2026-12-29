// GET /api/v1/catalogs, /catalogs/:id and /catalogs/:id/records/:key
//
// The catalogs Arcosmos hosts, for provenance: a value's `source` names a catalog, a
// release and a record, and these routes say what the catalog is, how to cite it, what
// each column of the release means (units and descriptions as the catalog publishes
// them), and what the record holds, column by column, exactly as stored.
//
// Read from catalogs, catalog_releases and catalog_columns, and for records the views
// measurements.ts reads (recordTable). Ingestion bookkeeping stays out: no table names,
// files, checksums, run ids or ingest versions, and none of the columns Arcosmos adds to
// a catalog's tables for its own use (see publicColumn).
import { z } from '@hono/zod-openapi'
import type { Sql } from '../db.ts'
import { ApiError } from './envelope.ts'
import { GAIA_DR3, GAIA_DR4, gaiaRecord } from './gaia-objects.ts'
import { gaia } from './gaia-sources.ts'
import { recordTable, type RecordTable } from './measurements.ts'
import { catalogInfo } from './objects.ts'
import {
  CatalogResponseSchema, CatalogRowResponseSchema, CatalogsResponseSchema, HOSTING,
  type CatalogDetail, type CatalogSummary, type ReleaseStatus, type RowValue,
} from './catalogs-schemas.ts'
import { apiRoute, createRouter } from './router.ts'
import { InvalidRequestSchema, NotFoundSchema, json, commonErrors } from './schemas.ts'

// --- Routes ---------------------------------------------------------------------------

export const catalogIdParam = z.string()
  .min(1, 'A catalog id must not be blank.')
  .max(100, 'A catalog id must be at most 100 characters.')
  .regex(/^[^\u0000-\u001f\u007f]*$/, 'A catalog id must not contain control characters.')

const recordKeyParam = z.string()
  .trim()
  .min(1, 'A record key must not be blank.')
  .max(200, 'A record key must be at most 200 characters.')
  .regex(/^[^\u0000-\u001f\u007f]*$/, 'A record key must not contain control characters.')

const listCatalogsRoute = apiRoute({
  method: 'get',
  path: '/catalogs',
  operationId: 'listCatalogs',
  tags: ['Catalogs'],
  summary: 'List the hosted catalogs',
  description:
    'Every catalog Arcosmos hosts, with its active release (the one the API reads now), its publisher, '
    + 'license, citation and homepage, ordered by id.\n\n'
    + 'Every value in a response names its `source`: a catalog and a release, such as '
    + '`"catalog": "gcns", "release": "2026-11-11"`. `GET /catalogs/{id}` documents that catalog: all '
    + 'its releases and what each column means.',
  responses: {
    200: json(CatalogsResponseSchema, 'The hosted catalogs.'),
    400: json(InvalidRequestSchema, 'A query parameter was given: the route takes none.'),
    ...commonErrors,
  },
})

const getCatalogRoute = apiRoute({
  method: 'get',
  path: '/catalogs/{id}',
  operationId: 'getCatalog',
  tags: ['Catalogs'],
  summary: 'Look up a catalog',
  description:
    'One catalog with its provenance: its publisher, license and citation, every release Arcosmos has '
    + 'loaded with its status and dates, and the tables and columns of the active release.\n\n'
    + '**Columns are documented as the catalog publishes them**: names, descriptions, units and UCDs '
    + "are the catalog's own. Measurements elsewhere in the API write units one way for every catalog, "
    + 'so a column in `days` gives measurements in `d`. Columns of earlier releases are not shown.\n\n'
    + '**Derived catalogs.** Arcosmos builds `nearby-stars` from CNS5 and GCNS. Each of its releases '
    + 'lists the releases it was built from in `derived_from`, and its columns are those Arcosmos '
    + 'computes. Cite the catalogs it was built from.',
  request: {
    params: z.object({
      id: catalogIdParam.openapi({ description: 'The catalog id, as `GET /catalogs` and `source.catalog` give it.', example: 'gcns' }),
    }),
  },
  responses: {
    200: json(CatalogResponseSchema, 'The catalog, its releases, and the columns of its active release.'),
    400: json(InvalidRequestSchema, 'The id is longer than 100 characters or has control characters.'),
    404: json(NotFoundSchema, 'No hosted catalog has the id.'),
    ...commonErrors,
  },
})

const getCatalogRowRoute = apiRoute({
  method: 'get',
  path: '/catalogs/{id}/records/{key}',
  operationId: 'getCatalogRecord',
  tags: ['Catalogs'],
  summary: 'Look up a catalog record',
  description:
    'One record of a catalog, exactly as its active release holds it: every column, each value as stored '
    + 'with the unit and description the catalog gives it. Use it to check a measurement against its '
    + 'source: `source.catalog` is the `id` and `source.record` the `key`.\n\n'
    + '**Keys.** SIMBAD: the oid. CNS5: the CNS5 number. GCNS: the Gaia EDR3 source id. NASA Exoplanet '
    + 'Archive: a planet name (`pl_name`), giving its row in the composite parameters table, or a host '
    + 'name (`hostname`), giving the row its stellar parameters are read from (its first planet in the '
    + "archive's order). JMDC: the star's name as the catalog writes it (`ID1`, such as `HD39801`), "
    + 'giving every measurement of the star, one row each, in `rows`. Hipparcos: the HIP number. Gaia DR3: '
    + 'the source id, for any of its 1.81 billion sources. Gaia DR4: the DR4 source id, for any of the 2.0 '
    + 'billion sources of its main catalogue, with its astrophysical parameters (table '
    + '`astrophysical_parameters`) after its core columns (`gaia_source`). Gaia DR4 exoplanet candidates: a '
    + 'candidate id (`Gaia-ASOI-00012`), giving its row of ESA\'s list, or a table and a DR4 source id '
    + '(`nss_two_body_orbit:4373465352415301632`), giving every row that table has for the source, in `rows`. '
    + 'A list of values (such as `correlations`) is written as PostgreSQL writes an array, `{0.1,-0.2}`.\n\n'
    + '`nearby-stars` has no records of its own: its rows are CNS5 and GCNS records, which `source` names '
    + 'in nearby-search results.',
  request: {
    params: z.object({
      id: catalogIdParam.openapi({ description: 'The catalog id, as `source.catalog` gives it.', example: 'gcns' }),
      key: recordKeyParam.openapi({
        description: 'The record key, as `source.record` gives it.',
        example: '5853498713190525696',
      }),
    }),
  },
  responses: {
    200: json(CatalogRowResponseSchema, 'The record.'),
    400: json(InvalidRequestSchema, 'A parameter is blank, too long, or has control characters.'),
    404: json(NotFoundSchema, 'No hosted catalog has the id, the catalog has no records to look up, or no record has the key.'),
    ...commonErrors,
  },
})

// --- Reading --------------------------------------------------------------------------

interface CatalogRow {
  id: string
  name: string
  provider: string
  release: string | null
  license: string | null
  citation: string | null
  homepage_url: string | null
  description: string | null
  hosting_tier: keyof typeof HOSTING
}

interface ReleaseRow {
  id: string
  status: ReleaseStatus
  retrieved_at: Date | null
  published_at: Date | null
  activated_at: Date | null
  derived_from: { catalog: string; release: string }[]
}

export interface ColumnRow {
  table_name: string
  table_rows: number | null
  column_name: string
  upstream_datatype: string | null
  pg_type: string
  unit: string | null
  ucd: string | null
  description: string | null
  documented: boolean
  limits: string | null
  derived: boolean
}

async function loadCatalogs(sql: Sql, id?: string): Promise<CatalogRow[]> {
  return sql<CatalogRow[]>`
    select c.id, c.name, c.provider, r.release_identifier as release, c.license, c.citation, c.homepage_url,
           c.description, c.hosting_tier
    from catalogs c
    left join catalog_releases r on r.catalog_id = c.id and r.status = 'active'
    ${id === undefined ? sql`` : sql`where c.id = ${id}`}
    order by c.id`
}

/** The column docs of a catalog's active release, every table, in the catalog's order. */
export async function activeColumns(sql: Sql, id: string): Promise<ColumnRow[]> {
  return sql<ColumnRow[]>`
    select col.table_name, (r.row_counts->>col.table_name)::float8 as table_rows, col.column_name,
           col.upstream_datatype, col.pg_type, col.unit, col.ucd, col.description, col.documented,
           col.details->>'limits' as limits, r.metadata ? 'inputs' as derived
    from catalog_releases r
    join catalog_columns col on col.catalog_release_id = r.id
    where r.catalog_id = ${id} and r.status = 'active'
    order by col.table_name, col.ordinal`
}

function summary(row: CatalogRow): CatalogSummary {
  const { hosting_tier, ...catalog } = row
  return { ...catalog, hosting: HOSTING[hosting_tier] }
}

/** Columns Arcosmos adds to a derived table for its own use: input release ids and raw-file rows. */
const BOOKKEEPING = new Set(['source_release_id', 'source_row'])

/**
 * Whether a column is the catalog's to document. A catalog retrieved from its publisher
 * shows the publisher's columns (they carry its declared datatype); what Arcosmos adds,
 * such as release ids and lookup keys, is left out. A catalog Arcosmos derives shows its
 * computed columns, less bookkeeping and index structures.
 */
export function publicColumn(column: ColumnRow): boolean {
  if (column.upstream_datatype !== null) return true
  return column.derived && column.pg_type !== 'cube' && !BOOKKEEPING.has(column.column_name)
}

/** A declared range, 'min/max' (VizieR's ReadMe limits). Either side may be empty. */
function limits(text: string | null) {
  const parts = text?.split('/')
  if (parts?.length !== 2) return undefined
  const [min, max] = parts.map((p) => (p.trim() === '' || !Number.isFinite(Number(p)) ? null : Number(p)))
  return min === null && max === null ? undefined : { min, max }
}

function tables(columns: ColumnRow[]): CatalogDetail['tables'] {
  const result: CatalogDetail['tables'] = []
  for (const column of columns) {
    if (!publicColumn(column)) continue
    let table = result.at(-1)
    if (table?.name !== column.table_name) {
      result.push(table = { name: column.table_name, rows: column.table_rows, columns: [] })
    }
    const range = limits(column.limits)
    table.columns.push({
      name: column.column_name,
      description: column.description,
      unit: column.unit,
      ucd: column.ucd,
      datatype: column.upstream_datatype,
      documented: column.documented,
      ...(range && { limits: range }),
    })
  }
  return result
}

const ARCHIVE = 'nasa-exoplanet-archive'

/**
 * Where a record key can be looked up in a catalog, in order, with the key to look up there
 * and what comes before it in `source.record`. The archive keys records internally as
 * 'planet:<pl_name>' and 'host:<hostname>', and `source.record` shows the bare name, so
 * both are tried. A Gaia DR4 candidate table's key is 'table:<source_id>'.
 */
function recordTables(catalog: string, key: string): { spec: RecordTable; key: string; prefix: string }[] {
  const found = catalog === ARCHIVE
    ? [recordTable(catalog, `planet:${key}`), recordTable(catalog, `host:${key}`)]
    : [recordTable(catalog, key)]
  return found.flatMap((f) => (f ? [{
    ...f,
    prefix: catalog !== ARCHIVE && key.endsWith(f.key) ? key.slice(0, key.length - f.key.length) : '',
  }] : []))
}

const INTEGER_RANGE: Record<string, bigint> = {
  smallint: 2n ** 15n - 1n,
  integer: 2n ** 31n - 1n,
  bigint: 2n ** 63n - 1n,
}

/**
 * The key as a value of the key column's type, written the way the API writes it
 * ('0042' is 42); null when no record could have it (not a number, or out of range).
 */
function keyFor(key: string, pgType: string): string | null {
  const max = INTEGER_RANGE[pgType]
  if (max === undefined) return key
  if (!/^-?\d{1,19}$/.test(key)) return null
  const n = BigInt(key)
  return n <= max && n >= -max - 1n ? n.toString() : null
}

/** A stored value for JSON: numbers JSON can't write (NaN, infinities) as text, dates as ISO. */
function jsonValue(value: unknown): RowValue['value'] {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

const iso = (date: Date | null) => date?.toISOString() ?? null

function metadata() {
  return { api_version: 'v1' as const, generated_at: new Date().toISOString() }
}

// --- Handlers -------------------------------------------------------------------------

export const catalogs = createRouter()
  .openapi(listCatalogsRoute, async (c) => {
    const rows = await loadCatalogs(c.var.db())
    return c.json({ data: rows.map(summary), metadata: metadata() }, 200)
  })
  .openapi(getCatalogRoute, async (c) => {
    const sql = c.var.db()
    const { id } = c.req.valid('param')
    const [[catalog], releases, columns] = await Promise.all([
      loadCatalogs(sql, id),
      // derived_from: the inputs a derived release records, by catalog and release name.
      sql<ReleaseRow[]>`
        select r.release_identifier as id, r.status, r.retrieved_at, r.upstream_published_at as published_at,
               r.activated_at,
               coalesce((
                 select json_agg(json_build_object('catalog', i.key, 'release', i.value->>'release_identifier')
                                 order by i.key)
                 from jsonb_each(case when jsonb_typeof(r.metadata->'inputs') = 'object'
                                      then r.metadata->'inputs' end) i
                 where i.value->>'release_identifier' is not null
               ), '[]'::json) as derived_from
        from catalog_releases r
        where r.catalog_id = ${id}
        order by r.created_at desc, r.id desc`,
      activeColumns(sql, id),
    ])
    if (!catalog) throw new ApiError(404, 'not_found', `No hosted catalog has id "${id}". GET /catalogs lists them.`)

    return c.json({
      data: {
        ...summary(catalog),
        releases: releases.map((r) => ({
          id: r.id,
          status: r.status,
          retrieved_at: iso(r.retrieved_at),
          published_at: iso(r.published_at),
          activated_at: iso(r.activated_at),
          derived_from: r.derived_from,
        })),
        tables: tables(columns),
      },
      metadata: metadata(),
    }, 200)
  })
  .openapi(getCatalogRowRoute, async (c) => {
    const sql = c.var.db()
    const { id, key } = c.req.valid('param')
    const [[catalog], columns] = await Promise.all([catalogInfo(sql, [id]), activeColumns(sql, id)])
    if (!catalog) throw new ApiError(404, 'not_found', `No hosted catalog has id "${id}". GET /catalogs lists them.`)

    // Gaia's rows are on R2, not in a table: the source is read from its tile.
    if (id === GAIA_DR3 || id === GAIA_DR4) {
      const sourceId = /^\d{1,19}$/.test(key) && BigInt(key) < 2n ** 63n ? BigInt(key) : null
      const row = sourceId === null ? null
        : await (id === GAIA_DR4 ? gaia().dr4(sourceId) : gaia().dr3(sourceId))
      if (!row) throw new ApiError(404, 'not_found', `${catalog.name} has no source with id "${key}".`)
      const record = gaiaRecord(row)
      // gaia_source's columns, then DR4's astrophysical parameters (a stable sort keeps each
      // table in its own order).
      const docs = columns.filter(publicColumn)
        .sort((a, b) => Number(a.table_name !== 'gaia_source') - Number(b.table_name !== 'gaia_source'))
      return c.json({
        data: {
          source: { catalog: catalog.id, release: catalog.release, record: key },
          table: docs[0]?.table_name ?? 'gaia_source',
          key_column: 'source_id',
          columns: docs.map((col) => ({
            name: col.column_name,
            value: record[col.column_name] ?? null,
            unit: col.unit,
            description: col.description,
          })),
        },
        metadata: { ...metadata(), catalogs: [catalog] },
      }, 200)
    }

    const specs = recordTables(id, key)
    if (specs.length === 0) {
      throw new ApiError(404, 'not_found', columns.some((col) => col.derived)
        ? `${catalog.name} is derived from other catalogs and has no records of its own. `
          + 'Values drawn from it name the records of those catalogs in `source`.'
        : `${catalog.name} has no records that can be looked up by key.`)
    }
    if (!catalog.release || columns.length === 0) {
      throw new ApiError(404, 'not_found', `${catalog.name} has no active release to read records from.`)
    }

    for (const { spec, key: tableKey, prefix } of specs) {
      const table = spec.table.split('.').at(-1)
      const docs = columns.filter((col) => col.table_name === table && publicColumn(col))
      const keyColumn = docs.find((col) => col.column_name === spec.key)
      const record = keyColumn ? keyFor(tableKey, keyColumn.pg_type) : null
      if (!keyColumn || record === null) continue

      const order = spec.order ? sql`order by ${sql(spec.order)}` : sql``
      const limit = spec.rows === 'all' ? sql`` : sql`limit 1`
      const rows = await sql<Record<string, unknown>[]>`
        select ${sql(docs.map((col) => col.column_name))} from ${sql(spec.table)}
        where ${sql(spec.key)} = ${record} ${order} ${limit}`
      const [row] = rows
      if (!row) continue

      const values = (r: Record<string, unknown>) => docs.map((col) => ({
        name: col.column_name,
        value: jsonValue(r[col.column_name]),
        unit: col.unit,
        description: col.description,
      }))
      return c.json({
        data: {
          source: { catalog: catalog.id, release: catalog.release, record: prefix + record },
          table: keyColumn.table_name,
          key_column: keyColumn.column_name,
          columns: values(row),
          ...(spec.rows === 'all' && { rows: rows.map(values) }),
        },
        metadata: { ...metadata(), catalogs: [catalog] },
      }, 200)
    }

    throw new ApiError(404, 'not_found', `${catalog.name} has no record with key "${key}"`
      + (id === ARCHIVE ? ' as a planet name (pl_name) or host name (hostname).' : '.'))
  })
