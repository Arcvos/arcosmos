// GET /api/v1/names
//
// Names as one types them, for a search box: "Betel" offers Betelgeuse, "Pro" Procyon and
// Proxima Centauri, "Garnet" the Garnet Star. complete_names() (db/migrations/0019) reads
// the name-like identifiers the loose match uses (SIMBAD's proper names, and our sources'
// names, aliases and display names), each object once by its best name: names starting
// with the query, then names with a word starting with it, each with a name typed in full
// first (db/migrations/0022), then most studied first (SIMBAD's count of publications),
// then, when neither finds any, names that look like it.
//
// Each completion carries `query`, what to request the object by: its name when the name
// resolves to it, else its id. "Fomalhaut b" the planet would otherwise lead to the star
// Fomalhaut B, which the name resolves to; the names are resolved as GET /objects resolves
// them (resolveOutcomes), so the two always agree.
import { z } from '@hono/zod-openapi'
import type { Sql } from '../db.ts'
import { catalogInfo, resolveOutcomes } from './objects.ts'
import { openEnum } from './open-enums.ts'
import { apiRoute, createRouter } from './router.ts'
import { CatalogSchema, IdentifierSchema, InvalidRequestSchema, ObjectSummarySchema, commonErrors, json } from './schemas.ts'

/** Completions given when `limit` is left out, and the most it may ask for. */
export const DEFAULT_COMPLETIONS = 8
export const MAX_COMPLETIONS = 20

const MATCHES = ['prefix', 'word', 'similar'] as const

// --- Schemas --------------------------------------------------------------------------

const NameCompletionSchema = z.object({
  name: z.string().openapi({ description: 'The name that matched what was typed.', example: 'Betelgeuse' }),
  match: openEnum(MATCHES).openapi({
    description: 'How: `prefix`, the name starts with the query (spaces and punctuation aside); `word`, one of its '
      + 'words does ("cent" in Proxima Centauri); `similar`, it looks like the query (a typo), offered only when '
      + 'no name starts with it.',
  }),
  object: ObjectSummarySchema,
  query: z.string().openapi({
    description: 'What to request the object by, from `GET /objects/{identifier}` or any other route: `name` when it '
      + 'resolves to this object, else the object\'s id, for a name another object answers to first.',
    example: 'Betelgeuse',
  }),
  citations: z.number().int().nullable().openapi({
    description: 'How many publications SIMBAD lists for the object, by which names of the same kind are '
      + 'ordered. Null without a SIMBAD record.',
    example: 1804,
  }),
}).openapi('NameCompletion', { description: 'A name that completes, or resembles, what was typed.' })

export const NamesResponseSchema = z.object({
  data: z.array(NameCompletionSchema),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    query: z.object({ q: z.string(), limit: z.number().int() }),
    catalogs: z.array(CatalogSchema),
  }).openapi('NamesMetadata'),
}).openapi('NamesResponse')

type NameCompletion = z.infer<typeof NameCompletionSchema>

// --- Route ----------------------------------------------------------------------------

const DESCRIPTION = [
  'Names that complete what someone is typing, for a search box: `Betel` offers Betelgeuse, `Pro` Procyon and '
    + 'Proxima Centauri, `Garnet` the Garnet Star. Each object appears once, by its best name.',
  '**What is searched.** Names, not designations: SIMBAD\'s proper names and the names, aliases and display '
    + 'names of the other catalogs, about 23,000. A designation (`HD 206936`) is resolved whole by '
    + '`GET /objects/{identifier}`. Case, spaces, punctuation and Greek letters are ignored as there.',
  '**Order.** Names starting with the query, then names with a word starting with it (`cent` in Proxima '
    + 'Centauri). In each, a name the query spells out in full comes first (`Saturn` offers the planet before '
    + 'the Saturn Nebula), then the most studied: by the publications SIMBAD lists for the object. When no name '
    + 'does, names that look like the query instead (`Betelgu` offers Betelgeuse), most alike first.',
  '**Picking one.** Request the object by its `query`: the name itself, or the object\'s id when the name '
    + 'resolves to another object first.',
  'A query needs two letters or digits; with fewer the list is empty.',
].join('\n\n')

export const namesRoute = apiRoute({
  method: 'get',
  path: '/names',
  operationId: 'completeNames',
  tags: ['Objects'],
  summary: 'Complete a name as it is typed',
  description: DESCRIPTION,
  request: {
    query: z.object({
      q: IdentifierSchema.openapi({ description: 'What has been typed so far.', example: 'Betel' }),
      limit: z.coerce.number<string>().int().min(1).max(MAX_COMPLETIONS).default(DEFAULT_COMPLETIONS).openapi({
        description: `How many names to give, at most ${MAX_COMPLETIONS}. ${DEFAULT_COMPLETIONS} when left out.`,
      }),
    }),
  },
  responses: {
    200: json(NamesResponseSchema, 'The names, best first; possibly none.'),
    400: json(InvalidRequestSchema, 'The query is blank or too long, or the limit is out of range.'),
    ...commonErrors,
  },
})

interface CompletionRow {
  object_id: string
  canonical_name: string
  object_type: string | null
  name: string
  kind: 1 | 2 | 3
  citations: number | null
  source_catalog_id: string
}

export async function completeNames(sql: Sql, q: string, limit: number) {
  const rows = await sql<CompletionRow[]>`select * from complete_names(${q}, ${limit})`
  // Each name as GET /objects would resolve it: the name itself when that is this object.
  const outcomes = await resolveOutcomes(sql, rows.map((r) => r.name))
  const data: NameCompletion[] = rows.map((r, i) => {
    const outcome = outcomes[i]
    const resolvesHere = outcome.status === 'resolved' && outcome.object.id === r.object_id
    return {
      name: r.name,
      match: MATCHES[r.kind - 1],
      object: { id: r.object_id, canonical_name: r.canonical_name, object_type: r.object_type },
      query: resolvesHere ? r.name : r.object_id,
      citations: r.citations,
    }
  })
  const catalogs = new Set(rows.map((r) => r.source_catalog_id))
  if (rows.some((r) => r.citations !== null)) catalogs.add('simbad')
  return { data, catalogs: [...catalogs] }
}

export const names = createRouter()
  .openapi(namesRoute, async (c) => {
    const sql = c.var.db()
    const { q, limit } = c.req.valid('query')
    const result = await completeNames(sql, q, limit)
    return c.json({
      data: result.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        query: { q, limit },
        catalogs: await catalogInfo(sql, result.catalogs),
      },
    }, 200)
  })
