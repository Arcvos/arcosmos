// GET /api/v1/names
//
// Names as one types them, for a search box: "Betel" offers Betelgeuse, "Pro" Procyon and
// Proxima Centauri, "Garnet" the Garnet Star, "UY Scu" UY Scuti. complete_names()
// (db/migrations/0019, 0024) reads the name-like identifiers the loose match uses
// (SIMBAD's proper names, our sources' names, aliases and display names, and the
// designations that serve as names, written out), each object once by its best name: names
// starting with the query, then names with a word starting with it, each with a name typed
// in full first (db/migrations/0022), then most studied first (SIMBAD's count of
// publications), then, when neither finds any, names that look like it.
//
// What was typed, taken whole, is resolved too, against stored objects (typedObject): the
// object it names comes first, as GET /objects would give it, and look-alikes go, since a
// name that resolves is no typo. "VY Canis Majoris" offered the components VY CMa A and B
// before the star itself, and "HD 206936", a designation no name list holds, nothing.
//
// Each completion carries `query`, what to request the object by: its name when the name
// resolves to it, else its id. "Fomalhaut b" the planet would otherwise lead to the star
// Fomalhaut B, which the name resolves to; the names are resolved as GET /objects resolves
// them (resolveOutcomes), so the two always agree.
import { z } from '@hono/zod-openapi'
import type { Sql } from '../db.ts'
import { type CandidateRow, catalogInfo, nameOutcome, resolveOutcomes } from './objects.ts'
import { openEnum } from './open-enums.ts'
import { apiRoute, createRouter } from './router.ts'
import { CatalogSchema, IdentifierSchema, InvalidRequestSchema, ObjectSummarySchema, commonErrors, json } from './schemas.ts'

/** Completions given when `limit` is left out, and the most it may ask for. */
export const DEFAULT_COMPLETIONS = 8
export const MAX_COMPLETIONS = 20

/** complete_names' kinds (1 to 3), then a whole query that resolves. */
const MATCHES = ['prefix', 'word', 'similar', 'resolved'] as const

// --- Schemas --------------------------------------------------------------------------

const NameCompletionSchema = z.object({
  name: z.string().openapi({ description: 'The name that matched what was typed.', example: 'Betelgeuse' }),
  match: openEnum(MATCHES).openapi({
    description: 'How: `prefix`, the name starts with the query (spaces and punctuation aside); `word`, one of its '
      + 'words does ("cent" in Proxima Centauri); `similar`, it looks like the query (a typo), offered only when '
      + 'no name starts with it and the query resolves to nothing; `resolved`, the whole query names this object '
      + 'as `GET /objects/{identifier}` would resolve it, though no name here completes it (a designation such as '
      + '`HD 206936`), and `name` is the identifier it matched.',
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
    + 'Proxima Centauri, `Garnet` the Garnet Star, `UY Scu` UY Scuti. Each object appears once, by its best name.',
  '**What is searched.** Names, and the designations that serve as names: SIMBAD\'s proper names, the names, '
    + 'aliases and display names of the other catalogs, and SIMBAD\'s Bayer, Flamsteed, variable-star, Wolf and '
    + 'Ross designations, written out as people write them (`alf Cen A` as Alpha Centauri A, `UY Sct` as UY '
    + 'Scuti), about 85,000. Case, spaces, punctuation and Greek letters are ignored, as by '
    + '`GET /objects/{identifier}`, so `UY Sct` completes as UY Scuti does. Any other designation (`HD 206936`) '
    + 'is offered once typed whole (below).',
  '**Order.** First, the object the whole query names, when it names one as `GET /objects/{identifier}` would '
    + 'resolve it: `VY Canis Majoris` offers the star before its components VY CMa A and B. Then names starting '
    + 'with the query, then names with a word starting with it (`cent` in Proxima Centauri). In each, a name the '
    + 'query spells out in full comes first (`Saturn` offers the planet before the Saturn Nebula), then the most '
    + 'studied: by the publications SIMBAD lists for the object. When no name does, and the query names nothing, '
    + 'names that look like the query instead (`Betelgu` offers Betelgeuse), most alike first.',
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

/** Letters and digits a query needs before anything is offered, as complete_names requires. */
const MIN_LETTERS = 2

/**
 * A GCVS name `CL <constellation>`, which normalize_identifier reads as SIMBAD's cluster
 * marker and the constellation alone (db/migrations/0004): "Tau" resolves to the variable
 * CL Tau, "Orion" to CL Ori.
 */
const CL_VARIABLE = /^cl\s+[a-z]+$/i

/**
 * The stored object the whole query names, as GET /objects resolves a name or designation
 * (nameOutcome): null when it names none, or several equally. No Gaia tiles are read: in a
 * search box, a Gaia id names another source at every digit typed.
 *
 * Not offered: a loose match (letters and digits alike, nothing exactly: "Stephenson 218",
 * which completion finds anyway), nor a CL variable the query doesn't name as one. Neither
 * is a sign that the query was meant whole.
 */
async function typedObject(sql: Sql, q: string): Promise<CandidateRow | null> {
  if (q.replace(/[^\p{L}\p{N}]/gu, '').length < MIN_LETTERS) return null
  const candidates = await sql<CandidateRow[]>`select * from resolve_identifier(${q})`
  if (nameOutcome(q, candidates).status !== 'resolved') return null
  const best = candidates[0]
  if (best.loose) return null
  if (CL_VARIABLE.test(best.matched_identifier) && !/^\s*cl\s/i.test(q)) return null
  return best
}

export async function completeNames(sql: Sql, q: string, limit: number) {
  const [completions, typed] = await Promise.all([
    sql<CompletionRow[]>`select * from complete_names(${q}, ${limit})`,
    typedObject(sql, q),
  ])
  // The object the query names comes first, by its completion when it has one, and
  // look-alikes go.
  let rows: CompletionRow[] = completions
  let resolved: CandidateRow | null = null
  if (typed) {
    const own = rows.find((r) => r.object_id === typed.object_id && r.kind !== 3)
    const rest = rows.filter((r) => r.object_id !== typed.object_id && r.kind !== 3)
    rows = own ? [own, ...rest] : rest.slice(0, limit - 1)
    if (!own) resolved = typed
  }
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
  if (resolved) {
    data.unshift({
      name: resolved.matched_identifier,
      match: 'resolved',
      object: { id: resolved.object_id, canonical_name: resolved.canonical_name, object_type: resolved.object_type },
      query: q,
      citations: resolved.citations,
    })
  }
  const catalogs = new Set(rows.map((r) => r.source_catalog_id))
  if (resolved) catalogs.add(resolved.source_catalog_id)
  if (data.some((c) => c.citations !== null)) catalogs.add('simbad')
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
