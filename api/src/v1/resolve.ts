// POST /api/v1/objects/resolve
//
// Resolves a list of identifiers at once, each exactly as GET /objects/{identifier} would,
// for researchers who start from a target list. One bad or unknown entry doesn't fail
// the request: each entry gets its own status, in the order sent. A resolved entry
// carries the object's position, so a target list comes back with coordinates.
import { z } from '@hono/zod-openapi'
import { apiRoute } from './router.ts'
import type { Sql } from '../db.ts'
import { positionsOf, resolveOutcomes, type Outcome } from './objects.ts'
import {
  CandidateSchema, CatalogSchema, IdentifierSchema, InvalidRequestSchema, ObjectSummarySchema, PositionSchema,
  ResolutionSchema, SuggestionSchema, UnsupportedMediaTypeSchema, json, commonErrors, orNull, type Position,
} from './schemas.ts'

export const MAX_BATCH = 100

const ResolvedSchema = z.object({
  query: z.string().openapi({ description: 'The identifier as sent.', example: 'Proxima Centauri' }),
  status: z.literal('resolved'),
  object: ObjectSummarySchema,
  position: orNull(PositionSchema).openapi({
    description: 'The object\'s position, as `GET /objects/{identifier}` gives it: as published, at the epoch '
      + 'stated, with no proper motion applied. Null when no hosted catalog gives one.',
  }),
  resolution: ResolutionSchema,
}).openapi('ResolvedIdentifier')

const AmbiguousEntrySchema = z.object({
  query: z.string(),
  status: z.literal('ambiguous'),
  message: z.string(),
  candidates: z.array(CandidateSchema).openapi({ description: 'The objects it could name. Resolve one by its id.' }),
}).openapi('AmbiguousIdentifier')

const NotFoundEntrySchema = z.object({
  query: z.string(),
  status: z.literal('not_found'),
  message: z.string(),
  suggestions: z.array(SuggestionSchema).optional().openapi({
    description: 'For a name or designation: objects whose names look like it, most alike first, up to 5. '
      + 'Suggestions, not matches: resolve one by its id.',
  }),
}).openapi('UnknownIdentifier')

const InvalidEntrySchema = z.object({
  query: z.string(),
  status: z.literal('invalid'),
  message: z.string().openapi({ example: 'An identifier must not be blank.' }),
}).openapi('InvalidIdentifier')

const ResolveEntrySchema = z.discriminatedUnion('status', [
  ResolvedSchema, AmbiguousEntrySchema, NotFoundEntrySchema, InvalidEntrySchema,
]).openapi('ResolveEntry', { description: 'What one identifier resolved to.' })

export const ResolveResponseSchema = z.object({
  data: z.array(ResolveEntrySchema).openapi({ description: 'One entry per identifier sent, in the same order.' }),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    counts: z.object({
      resolved: z.number().int(),
      ambiguous: z.number().int(),
      not_found: z.number().int(),
      invalid: z.number().int(),
    }),
    catalogs: z.array(CatalogSchema).openapi({
      description: 'The catalogs the identifiers were matched in, and those the positions come from.',
    }),
  }).openapi('ResolveMetadata'),
}).openapi('ResolveResponse')

export const resolveBatchRoute = apiRoute({
  method: 'post',
  path: '/objects/resolve',
  operationId: 'resolveIdentifiers',
  tags: ['Objects'],
  summary: 'Resolve many identifiers',
  description:
    `Resolves up to ${MAX_BATCH} names, designations or object ids at once, each exactly as `
    + '`GET /objects/{identifier}` would. Every entry gets its own status (`resolved`, `ambiguous`, '
    + '`not_found` or `invalid`) in the order sent, so one bad entry doesn\'t fail the list. A resolved '
    + 'entry carries the object\'s position, with its frame, epoch, uncertainty and source. Use the '
    + 'returned ids with the other endpoints.',
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z.object({
            identifiers: z.array(z.string().max(1000, 'An identifier must be at most 1000 characters.'))
              .min(1, 'Send at least one identifier.')
              .max(MAX_BATCH, `Send at most ${MAX_BATCH} identifiers.`)
              .openapi({ example: ['Proxima Centauri', 'TRAPPIST-1 e', 'M 31', 'Gaia DR3 5853498713190525696'] }),
          }).openapi('ResolveRequest'),
        },
      },
    },
  },
  responses: {
    200: json(ResolveResponseSchema, 'One entry per identifier, in the order sent.'),
    400: json(InvalidRequestSchema, 'The body is not `{ "identifiers": [...] }` with 1 to 100 strings.'),
    415: json(UnsupportedMediaTypeSchema, 'The body is not sent as JSON.'),
    ...commonErrors,
  },
})

export type ResolveEntry = z.infer<typeof ResolveEntrySchema>

export async function resolveBatch(sql: Sql, identifiers: string[]) {
  // Each identifier is validated as the path parameter is, but failing one only marks it.
  const checked = identifiers.map((raw) => ({ raw, parsed: IdentifierSchema.safeParse(raw) }))
  const valid = checked.flatMap((c) => (c.parsed.success ? [c.parsed.data] : []))
  const outcomes = valid.length ? await resolveOutcomes(sql, valid) : []
  const positions = await positionsOf(sql, outcomes.flatMap((o) => (o.status === 'resolved' ? [o.object.id] : [])))

  let next = 0
  const data: ResolveEntry[] = checked.map(({ raw, parsed }) => {
    if (!parsed.success) {
      return { query: raw, status: 'invalid', message: parsed.error.issues.map((i) => i.message).join(' ') }
    }
    return entry(raw, outcomes[next++], positions)
  })

  const counts = { resolved: 0, ambiguous: 0, not_found: 0, invalid: 0 }
  for (const d of data) counts[d.status]++
  const catalogs = data.flatMap((d) => d.status !== 'resolved' ? [] : [
    ...(d.resolution.method === 'identifier' ? [d.resolution.source_catalog] : []),
    ...(d.position?.source ? [d.position.source.catalog] : []),
  ])
  return { data, counts, catalogs }
}

function entry(query: string, outcome: Outcome, positions: Map<string, Position | null>): ResolveEntry {
  switch (outcome.status) {
    case 'resolved': return {
      query, status: 'resolved', object: outcome.object,
      position: positions.get(outcome.object.id) ?? null, resolution: outcome.resolution,
    }
    case 'ambiguous': return { query, status: 'ambiguous', message: outcome.message, candidates: outcome.candidates }
    case 'not_found':
      return {
        query, status: 'not_found', message: outcome.message,
        ...(outcome.suggestions && { suggestions: outcome.suggestions }),
      }
  }
}
