// GET /api/v1/objects/:identifier
//
// Resolves a name, designation or object id to one object and returns what the hosted
// catalogs hold for it: position, identifiers, relations, and measurements per source.
import { z } from '@hono/zod-openapi'
import { apiRoute } from './router.ts'
import type { Sql } from '../db.ts'
import type { Row as GaiaRow } from '../gaia/catalog.ts'
import { derivedValues } from './derived.ts'
import { ApiError } from './envelope.ts'
import {
  DR3_NEIGHBOURHOOD, DR4_EPOCH, GAIA_DR3, GAIA_DR4, type GaiaMatch, SAME_SOURCE_ID_AND_POSITION, gaiaDesignation,
  gaiaDesignationId, gaiaDr4Designation, gaiaDr4DesignationId, gaiaDr4Measurements, gaiaDr4SourceOfObjectId, gaiaDr4Summary, gaiaDr4Type, gaiaMeasurements, gaiaPosition, gaiaSourceOfObjectId,
  gaiaSummary,
} from './gaia-objects.ts'
import { gaia } from './gaia-sources.ts'
import {
  type RecordTable, measurementsFrom, num, readCompanionsOf, readRecordsOf, recordLabel, recordTable, reference, text, type Row,
} from './measurements.ts'
import {
  AmbiguousSchema, IdentifierSchema, InvalidRequestSchema, UnknownIdentifierSchema, ObjectResponseSchema, json, commonErrors,
  type Candidate, type CatalogInfo, type Measurement, type ObjectSummary, type Position, type Resolution, type Source,
  type Suggestion,
} from './schemas.ts'

export const getObjectRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}',
  operationId: 'getObject',
  tags: ['Objects'],
  summary: 'Look up an object',
  description:
    'Resolves a name, a designation in any hosted catalog, or an Arcosmos object id to one object, '
    + 'and returns its position, identifiers, relations, and every measurement the hosted catalogs '
    + 'publish for it, each with its unit, uncertainty, reference and source. `derived` adds values the API '
    + 'computes from those measurements, such as a star\'s radius from its measured angular diameter and its '
    + 'parallax, each with its method and inputs.\n\n'
    + 'Names are matched ignoring case, spacing and common spelling variants (`alpha Cen A` finds '
    + '`alf Cen A`). When a name fits several objects equally well the response is a 300 listing them; '
    + 'request one by its id.\n\n'
    + '**Any Gaia DR3 source.** `Gaia DR3 <source id>` resolves for every one of Gaia DR3\'s 1.81 billion '
    + 'sources. Most have never been named or matched to anything, and such a source is answered as an object '
    + 'of its own: its designation, its position with Gaia\'s error ellipse, and Gaia\'s measurements, with no '
    + 'type, no other identifiers and no relations. Its `id` is computed from the source id (a version-8 UUID '
    + 'beginning `67616961-0003`), so it is the same on every request and works wherever an object id does. '
    + 'Should the source later be matched to an object, that id leads to it. '
    + '`GET /catalogs/gaia-dr3/records/{source_id}` gives all 32 columns held for a source.\n\n'
    + '**Gaia DR4.** `Gaia DR4 <source id>` resolves for every one of the 2.0 billion sources in DR4\'s main '
    + 'catalogue. DR4 numbered its sources afresh, so the same number can name another star in DR3: DR4\'s '
    + 'own cross-match (`dr3_neighbourhood`) links them. It leaves out many sources with a non-single-star '
    + 'solution, so a DR4 source it gives no DR3 counterpart is linked to the DR3 source of its own number when '
    + 'that source, moved to DR4\'s epoch by its proper motion and parallax, lies within 1" of it and their G '
    + 'magnitudes are within 1 (`same_source_id_and_position`). A DR4 source whose DR3 counterpart has an object '
    + 'resolves to that object. Otherwise it is an object of its own, with an id beginning `67616961-0004`, '
    + 'typed from DR4\'s class probabilities (`GET /types` gives the rule; `object_type_source` is then '
    + '`gaia-dr4`). '
    + 'DR4 is the default for such stars: a DR3 designation or id with a probable DR4 counterpart resolves '
    + 'to the DR4 object (an id with `merged_from`), listing the DR3 designation among its identifiers. '
    + 'A stored object whose Gaia DR3 source has a DR4 counterpart lists its DR4 designation and DR4\'s '
    + 'measurements too, apart from DR3\'s. DR4\'s astrophysical parameters are model estimates, never '
    + 'measurements: their quantities end in `_estimated`, their `basis` names the pipeline (GSP-Phot, '
    + 'FLAME, ESP-UCD), and their uncertainty is the 16th and 84th percentiles ESA publishes, or none where '
    + 'ESA gives none. ESA\'s warnings come with the values they concern: the module each came from '
    + '(`basis`), the unreliable-astrometry and unreliable-photometry flags, and the parallax zero-point '
    + '(`parallax_zero_point`) to subtract before computing a distance. '
    + '`GET /catalogs/gaia-dr4/records/{source_id}` gives all 98 columns held for a source.',
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({
        description: 'A name (`Proxima Centauri`), a designation (`HD 209458 b`, `Gaia DR3 5853498713190525696`) '
          + 'or an object id.',
        example: 'Proxima Centauri',
      }),
    }),
  },
  responses: {
    200: json(ObjectResponseSchema, 'The object, with its data from every hosted catalog.'),
    300: json(AmbiguousSchema, 'The identifier names several objects equally well. `details.candidates` lists them.'),
    400: json(InvalidRequestSchema, 'The identifier is blank, longer than 200 characters, or has control characters.'),
    404: json(UnknownIdentifierSchema, 'No object is known by the identifier.'),
    ...commonErrors,
  },
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_CANDIDATES = 10

/** How the query relates to the object's own names (resolve_identifier's name_match). */
const NAME_MATCH = ['alias', 'name_variant', 'name'] as const

/**
 * A tie between equally good candidates is broken only when SIMBAD lists at least this many
 * times as many publications for the first as for the next: "M 87" is the galaxy, not the
 * star SIMBAD also files under that name, while near-equal pairs stay ambiguous.
 */
export const CITATION_FACTOR = 10

export interface CandidateRow {
  object_id: string
  canonical_name: string
  object_type: string | null
  matched_identifier: string
  namespace: string
  confidence: number
  method: string
  source_catalog_id: string
  name_match: number
  /**
   * 1 when the object is named with mu or nu written as the query writes it: as a Greek
   * letter, or in capitals as a variable-star name ('MU Cep'). See db/migrations/0016.
   */
  letter_match: number
  /** Publications SIMBAD lists for the object (basic.nbref); null without a SIMBAD record. */
  citations: number | null
  /** True when only the loose key matched: letters and digits alike, nothing exactly. */
  loose: boolean
  /**
   * What ranks before the rest: 2 when the query is a name curated for the object, 0 for an
   * empty SIMBAD record beside an object the query names as exactly, else 1. See
   * db/migrations/0029.
   */
  standing: number
}

/** Two candidates the query names equally well: the same standing, confidence and both ranks. */
function tied(a: CandidateRow, b: CandidateRow): boolean {
  return a.standing === b.standing && a.confidence === b.confidence
    && a.letter_match === b.letter_match && a.name_match === b.name_match
}

function matchOf(c: CandidateRow) {
  return c.loose ? 'loose' as const : NAME_MATCH[c.name_match] ?? 'alias'
}

function candidateView(c: CandidateRow): Candidate {
  return {
    id: c.object_id,
    canonical_name: c.canonical_name,
    object_type: c.object_type,
    matched_identifier: c.matched_identifier,
    match: matchOf(c),
    confidence: c.confidence,
    citations: c.citations,
  }
}

/** Whether the first of two tied candidates is cited enough more to be chosen. */
function citedFarMore(best: CandidateRow, next: CandidateRow): boolean {
  return (best.citations ?? 0) >= CITATION_FACTOR * Math.max(next.citations ?? 0, 1)
}

/** What resolving one identifier came to. */
export type Outcome =
  | { status: 'resolved'; object: ObjectSummary; resolution: Resolution }
  | { status: 'ambiguous'; message: string; candidates: Candidate[] }
  | { status: 'not_found'; message: string; suggestions?: Suggestion[] }

interface IdRow {
  requested: string
  id: string
  canonical_name: string
  object_type: string | null
}

/** An object id's outcome, following a merge to the object it was merged into. */
function idOutcome(query: string, row: IdRow | undefined): Outcome {
  if (!row) return { status: 'not_found', message: `No object has id ${query}.` }
  const object = { id: row.id, canonical_name: row.canonical_name, object_type: row.object_type }
  return {
    status: 'resolved',
    object,
    resolution: row.requested === row.id
      ? { query, method: 'object_id' }
      : { query, method: 'object_id', merged_from: row.requested },
  }
}

/**
 * The outcome of resolve_identifier's candidates (best first, ties ordered by citations) for
 * a name or designation. A tie is ambiguous unless the first is cited CITATION_FACTOR times
 * as often as the next.
 */
export function nameOutcome(query: string, candidates: CandidateRow[]): Outcome {
  const [best, next] = candidates
  if (!best) return { status: 'not_found', message: `No object is known by "${query}".` }
  const chosenByCitations = next !== undefined && tied(next, best)
  if (chosenByCitations && !citedFarMore(best, next)) {
    const equal = candidates.filter((c) => tied(c, best))
    return {
      status: 'ambiguous',
      message: `"${query}" names ${equal.length} objects equally well. Request one by its id.`,
      candidates: candidates.slice(0, MAX_CANDIDATES).map(candidateView),
    }
  }
  return {
    status: 'resolved',
    object: { id: best.object_id, canonical_name: best.canonical_name, object_type: best.object_type },
    resolution: {
      query,
      method: 'identifier',
      matched_identifier: best.matched_identifier,
      namespace: best.namespace,
      match: matchOf(best),
      confidence: best.confidence,
      matched_by: best.method,
      source_catalog: best.source_catalog_id,
      ...(chosenByCitations && { chosen_by: 'citations' as const }),
      other_candidates: candidates.slice(1, MAX_CANDIDATES).map(candidateView),
    },
  }
}

const ID_ROWS = (sql: Sql, ids: string[]) => sql<IdRow[]>`
  select a.id as requested, o.id, o.canonical_name, o.object_type
  from astronomical_objects a
  join astronomical_objects o on o.id = coalesce(a.merged_into, a.id)
  where a.id in ${sql(ids)}`

const candidates = (sql: Sql, query: string) => sql<CandidateRow[]>`select * from resolve_identifier(${query})`

/** How many names a query nothing matches gets suggested. */
export const MAX_SUGGESTIONS = 5

interface SuggestionRow {
  query: string
  object_id: string
  canonical_name: string
  object_type: string | null
  name: string
  score: number
  citations: number | null
}

/**
 * Names that look like each query, for queries nothing matches (suggest_names, 0018): the
 * most similar first, up to MAX_SUGGESTIONS each. One round trip for all of them.
 */
async function suggestionsFor(sql: Sql, queries: string[]): Promise<Map<string, Suggestion[]>> {
  const found = new Map<string, Suggestion[]>(queries.map((q) => [q, []]))
  if (queries.length === 0) return found
  const rows = await sql<SuggestionRow[]>`
    select q.query, s.*
    from json_array_elements_text(${JSON.stringify(queries)}::text::json) as q(query)
    cross join lateral suggest_names(q.query, ${MAX_SUGGESTIONS}) s`
  for (const r of rows) {
    found.get(r.query)?.push({
      id: r.object_id, canonical_name: r.canonical_name, object_type: r.object_type,
      name: r.name, similarity: r.score, citations: r.citations,
    })
  }
  return found
}

/** Adds suggestions to the outcomes of names nothing matched (not ids: they aren't names). */
async function suggest(sql: Sql, queries: string[], outcomes: Outcome[]): Promise<void> {
  const unknown = outcomes.flatMap((o, i) => (o.status === 'not_found' && !UUID.test(queries[i]) ? [i] : []))
  if (unknown.length === 0) return
  const found = await suggestionsFor(sql, [...new Set(unknown.map((i) => queries[i]))])
  for (const i of unknown) {
    const outcome = outcomes[i]
    if (outcome.status === 'not_found') outcomes[i] = { ...outcome, suggestions: found.get(queries[i]) ?? [] }
  }
}

/** Resolves an identifier (already validated by IdentifierSchema), without throwing. */
export async function resolveOutcome(sql: Sql, query: string): Promise<Outcome> {
  let outcome = UUID.test(query)
    ? idOutcome(query, (await ID_ROWS(sql, [query]))[0])
    : nameOutcome(query, await candidates(sql, query))
  if (outcome.status === 'not_found') outcome = (await gaiaOutcome(sql, query)) ?? outcome
  const outcomes = [outcome]
  await suggest(sql, [query], outcomes)
  return outcomes[0]
}

/**
 * What an identifier no stored object answers to comes to, if it names a Gaia DR3 source:
 * the source's own designation, or the id computed for it (gaia-objects.ts). The source
 * is read from the Gaia tiles, and stands as an object of its own. Null when the
 * identifier is neither, or Gaia DR3 has no such source.
 */
async function gaiaOutcome(sql: Sql, query: string): Promise<Outcome | null> {
  const dr4FromId = UUID.test(query) ? gaiaDr4SourceOfObjectId(query) : null
  const dr4Source = dr4FromId ?? gaiaDr4DesignationId(query)
  if (dr4Source !== null) return gaiaDr4Outcome(sql, query, dr4Source, dr4FromId !== null)

  const fromId = UUID.test(query) ? gaiaSourceOfObjectId(query) : null
  const sourceId = fromId ?? gaiaDesignationId(query)
  if (sourceId === null) return null
  if (fromId !== null) {
    // An id computed before the source was matched to a stored object now leads to that
    // object, as a merged object's id does.
    const stored = nameOutcome(gaiaDesignation(sourceId), await candidates(sql, gaiaDesignation(sourceId)))
    if (stored.status === 'resolved') {
      return { ...stored, resolution: { query, method: 'object_id', merged_from: query } }
    }
  }
  // DR4 is the default for a source no stored object stands for: a DR3 source with a
  // probable DR4 counterpart is that DR4 source's object, and its DR3 id leads there.
  const dr4 = await gaia().dr4Of(sourceId)
  if (dr4 !== null) {
    return {
      status: 'resolved',
      object: await gaiaDr4Object(dr4.source),
      resolution: fromId !== null
        ? { query, method: 'object_id', merged_from: query }
        : {
            query,
            method: 'identifier',
            matched_identifier: gaiaDesignation(sourceId),
            namespace: 'gaia_dr3',
            match: 'name',
            confidence: 1,
            matched_by: dr4.by,
            source_catalog: GAIA_DR4,
            other_candidates: [],
          },
    }
  }
  if (!(await gaia().exists(sourceId))) return null
  return {
    status: 'resolved',
    object: gaiaSummary(sourceId),
    resolution: fromId !== null
      ? { query, method: 'object_id' }
      : {
          query,
          method: 'identifier',
          matched_identifier: gaiaDesignation(sourceId),
          namespace: 'gaia_dr3',
          match: 'name',
          confidence: 1,
          matched_by: 'catalog_record',
          source_catalog: GAIA_DR3,
          other_candidates: [],
        },
  }
}

/**
 * What a Gaia DR4 designation or computed id comes to: the stored object its DR3
 * counterpart stands for, when there is one, else the DR4 source as an object of its own.
 * Null when Gaia DR4 has no such source. The counterpart is ESA's (dr3_source_id), else the
 * DR3 source of the same number when it is this source by position: that is read from the
 * tiles only once a stored object is known to stand for the number, which is rare.
 */
async function gaiaDr4Outcome(sql: Sql, query: string, sourceId: bigint, fromId: boolean): Promise<Outcome | null> {
  const link = await gaia().dr4Link(sourceId)
  if (!link) return null
  const byDesignation = (matchedBy: string): Resolution => ({
    query,
    method: 'identifier',
    matched_identifier: gaiaDr4Designation(sourceId),
    namespace: 'gaia_dr4',
    match: 'name',
    confidence: 1,
    matched_by: matchedBy,
    source_catalog: GAIA_DR4,
    other_candidates: [],
  })
  const dr3: GaiaMatch | null = link.dr3 !== null
    ? { source: link.dr3, by: DR3_NEIGHBOURHOOD }
    : { source: sourceId, by: SAME_SOURCE_ID_AND_POSITION }
  const stored = nameOutcome(gaiaDesignation(dr3.source), await candidates(sql, gaiaDesignation(dr3.source)))
  if (stored.status === 'resolved'
      && (dr3.by === DR3_NEIGHBOURHOOD || await gaia().sameNumberDr3(sourceId) === sourceId)) {
    return {
      ...stored,
      resolution: fromId ? { query, method: 'object_id', merged_from: query } : byDesignation(dr3.by),
    }
  }
  return {
    status: 'resolved',
    object: await gaiaDr4Object(sourceId),
    resolution: fromId ? { query, method: 'object_id' } : byDesignation('catalog_record'),
  }
}

/**
 * Resolves many identifiers (each already validated), in their order. Names are resolved
 * in up to `parallel` queries at once, one database round trip per chunk.
 */
export async function resolveOutcomes(sql: Sql, queries: string[], parallel = 5): Promise<Outcome[]> {
  const ids = [...new Set(queries.filter((q) => UUID.test(q)))]
  const names = queries.filter((q) => !UUID.test(q))
  const chunkSize = Math.max(1, Math.ceil(names.length / parallel))
  const chunks: string[][] = []
  for (let i = 0; i < names.length; i += chunkSize) chunks.push(names.slice(i, i + chunkSize))

  const [idRows, ...chunkRows] = await Promise.all([
    ids.length ? ID_ROWS(sql, ids) : Promise.resolve([] as IdRow[]),
    ...chunks.map((chunk) => sql<(CandidateRow & { ord: number })[]>`
      select q.ord::int as ord, r.*
      from json_array_elements_text(${JSON.stringify(chunk)}::text::json) with ordinality as q(query, ord)
      cross join lateral resolve_identifier(q.query) r
      order by q.ord, r.standing desc, r.confidence desc, r.letter_match desc, r.name_match desc,
               r.citations desc nulls last, r.canonical_name`),
  ])

  const byName = new Map<string, CandidateRow[]>()
  chunks.forEach((chunk, c) => {
    const rows = chunkRows[c]
    chunk.forEach((name, i) => byName.set(name, rows.filter((r) => r.ord === i + 1)))
  })
  const outcomes = queries.map((q) => UUID.test(q)
    ? idOutcome(q, idRows.find((r) => r.requested.toLowerCase() === q.toLowerCase()))
    : nameOutcome(q, byName.get(q) ?? []))
  // Those nothing stored answers to may be Gaia sources, read from the tiles a few at a time.
  const unknown = outcomes.flatMap((o, i) => (o.status === 'not_found' ? [i] : []))
  for (let at = 0; at < unknown.length; at += parallel) {
    await Promise.all(unknown.slice(at, at + parallel).map(async (i) => {
      outcomes[i] = (await gaiaOutcome(sql, queries[i])) ?? outcomes[i]
    }))
  }
  await suggest(sql, queries, outcomes)
  return outcomes
}

/**
 * Resolves names against stored objects alone, in one round trip: no Gaia tiles are read
 * and no names are suggested, so a name nothing stored answers to is not_found. For lists
 * that name many objects by designations a stored object may hold, as the exoplanet
 * candidates name their hosts' Gaia DR3 sources.
 */
export async function storedOutcomes(sql: Sql, names: string[]): Promise<Outcome[]> {
  if (names.length === 0) return []
  const rows = await sql<(CandidateRow & { ord: number })[]>`
    select q.ord::int as ord, r.*
    from json_array_elements_text(${JSON.stringify(names)}::text::json) with ordinality as q(query, ord)
    cross join lateral resolve_identifier(q.query) r
    order by q.ord, r.standing desc, r.confidence desc, r.letter_match desc, r.name_match desc,
             r.citations desc nulls last, r.canonical_name`
  const byOrd = new Map<number, CandidateRow[]>()
  for (const row of rows) {
    const list = byOrd.get(row.ord)
    if (list) list.push(row)
    else byOrd.set(row.ord, [row])
  }
  return names.map((name, i) => nameOutcome(name, byOrd.get(i + 1) ?? []))
}

/** Resolves an identifier (already validated by IdentifierSchema) to one object, or throws. */
export async function resolveObject(sql: Sql, query: string): Promise<{ id: string; resolution: Resolution }> {
  const outcome = await resolveOutcome(sql, query)
  switch (outcome.status) {
    case 'resolved': return { id: outcome.object.id, resolution: outcome.resolution }
    case 'not_found':
      throw new ApiError(404, 'not_found', outcome.message,
        outcome.suggestions ? { suggestions: outcome.suggestions } : undefined)
    case 'ambiguous': throw new ApiError(300, 'ambiguous_identifier', outcome.message, { candidates: outcome.candidates })
  }
}

/** An object's position columns, and the release its position was read from. */
interface PositionRow {
  ra_deg: number | null
  dec_deg: number | null
  coord_frame: string | null
  coord_epoch: number | null
  position_catalog_id: string | null
  position_release: string | null
}

interface ObjectRow extends PositionRow {
  id: string
  canonical_name: string
  object_type: string | null
  object_type_catalog_id: string | null
}

interface RecordRow {
  catalog_id: string
  record_key: string
  match_method: string
  confidence: number
  release: string | null
}

interface IdentifierRow {
  identifier: string
  namespace: string
  confidence: number
  method: string
  catalog: string
  release: string | null
}

interface RelationRow {
  relation: 'orbits' | 'orbited_by'
  id: string
  canonical_name: string
  object_type: string | null
  confidence: number
  method: string
  catalog: string
  release: string | null
}

interface IdentifierView {
  identifier: string
  namespace: string
  sources: (Source & { confidence: number; method: string })[]
}

/** One entry per identifier as written (case and spacing aside), listing every source. */
function groupIdentifiers(rows: IdentifierRow[]): IdentifierView[] {
  const groups = new Map<string, IdentifierView>()
  for (const row of rows) {
    const identifier = row.identifier.replace(/\s+/g, ' ').trim()
    const key = identifier.toLowerCase()
    let group = groups.get(key)
    if (!group) groups.set(key, group = { identifier, namespace: row.namespace, sources: [] })
    group.sources.push({ catalog: row.catalog, release: row.release, confidence: row.confidence, method: row.method })
  }
  const rank = (namespace: string) => (namespace === 'name' ? 0 : 1)
  return [...groups.values()].sort((a, b) =>
    rank(a.namespace) - rank(b.namespace)
    || a.namespace.localeCompare(b.namespace)
    || a.identifier.localeCompare(b.identifier, 'en', { numeric: true }))
}

/**
 * A Gaia DR3 source that has no stored object, as an object: its designation, its position
 * and its measurements, all from its one row of the Gaia tiles. It has no other
 * identifiers, no relations and no type, since nothing has matched it to anything.
 */
async function loadGaiaObject(sql: Sql, sourceId: bigint) {
  const [row, catalogs] = await Promise.all([gaia().dr3(sourceId), catalogInfo(sql, [GAIA_DR3])])
  const summary = gaiaSummary(sourceId)
  if (!row) throw new ApiError(404, 'not_found', `No object has id ${summary.id}.`)
  const release = catalogs[0]?.release ?? null
  const source: Source = { catalog: GAIA_DR3, release, record: String(sourceId) }
  const measurements = gaiaMeasurements(row, source)
  return {
    data: {
      ...summary,
      object_type_source: null,
      position: gaiaPosition(row, { catalog: GAIA_DR3, release }),
      identifiers: [{
        identifier: summary.canonical_name,
        namespace: 'gaia_dr3',
        sources: [{ catalog: GAIA_DR3, release, confidence: 1, method: 'catalog_record' }],
      }],
      relations: [],
      measurements,
      derived: derivedValues([measurements]),
      sources: [{
        catalog: GAIA_DR3, release, record: String(sourceId),
        match: { method: 'catalog_record', confidence: 1 },
      }],
    },
    catalogs,
  }
}

/**
 * A Gaia DR4 source that no stored object stands for, as an object: its designation (and its
 * DR3 counterpart's), its position, and its measurements and model estimates, from its core
 * row and its companion's. DR4 is the default for such a source, so DR3's row isn't read:
 * `sources` points to it.
 */
async function loadGaiaDr4Object(sql: Sql, sourceId: bigint) {
  const [row, catalogs] = await Promise.all([gaia().dr4(sourceId), catalogInfo(sql, [GAIA_DR4, GAIA_DR3])])
  const summary = gaiaDr4Summary(sourceId, gaiaDr4Type(row))
  if (!row) throw new ApiError(404, 'not_found', `No object has id ${summary.id}.`)
  const releaseOf = (catalog: string) => catalogs.find((c) => c.id === catalog)?.release ?? null
  const release = releaseOf(GAIA_DR4)
  const source: Source = { catalog: GAIA_DR4, release, record: String(sourceId) }
  const match = await gaia().dr3Of(sourceId)
  const dr3 = match === null ? null : String(match.source)
  const measurements = gaiaDr4Measurements(row, source)
  return {
    data: {
      ...summary,
      object_type_source: summary.object_type ? { catalog: GAIA_DR4, release } : null,
      position: gaiaPosition(row, { catalog: GAIA_DR4, release }, DR4_EPOCH),
      identifiers: [
        {
          identifier: summary.canonical_name,
          namespace: 'gaia_dr4',
          sources: [{ catalog: GAIA_DR4, release, confidence: 1, method: 'catalog_record' }],
        },
        ...(dr3 ? [{
          identifier: `Gaia DR3 ${dr3}`,
          namespace: 'gaia_dr3',
          sources: [{ catalog: GAIA_DR4, release, confidence: 1, method: match!.by }],
        }] : []),
      ],
      relations: [],
      measurements,
      derived: derivedValues([measurements]),
      sources: [
        { catalog: GAIA_DR4, release, record: String(sourceId), match: { method: 'catalog_record', confidence: 1 } },
        ...(dr3 ? [{
          catalog: GAIA_DR3, release: releaseOf(GAIA_DR3), record: dr3,
          match: { method: match!.by, confidence: 1 },
        }] : []),
      ],
    },
    catalogs: dr3 ? catalogs : catalogs.filter((c) => c.id === GAIA_DR4),
  }
}

/**
 * What Gaia DR4 adds to a stored object: for each Gaia DR3 source it lists (at most two),
 * the DR4 source that source probably is, with its designation, record and measurements.
 * Nothing when the object lists none, or DR4 can't be read.
 */
async function dr4OfStored(sql: Sql, identifiers: IdentifierRow[]) {
  const dr3 = [...new Set(identifiers.flatMap((i) => {
    const sourceId = i.namespace === 'gaia_dr3' ? gaiaDesignationId(i.identifier) : null
    return sourceId === null ? [] : [sourceId]
  }))].slice(0, 2)
  const found = (await Promise.all(dr3.map(async (sourceId) => {
    const match = await gaia().dr4Of(sourceId)
    const row = match === null ? null : await gaia().dr4(match.source)
    return match === null || !row ? null : { dr4: match.source, by: match.by, row }
  }))).filter((f) => f !== null)
  if (found.length === 0) return []
  const release = (await catalogInfo(sql, [GAIA_DR4]))[0]?.release ?? null
  return found.map(({ dr4, by, row }) => {
    const source: Source = { catalog: GAIA_DR4, release, record: String(dr4) }
    return {
      identifier: {
        identifier: gaiaDr4Designation(dr4), namespace: 'gaia_dr4', confidence: 1, method: by,
        catalog: GAIA_DR4, release,
      } satisfies IdentifierRow,
      measurements: gaiaDr4Measurements(row, source),
      source: {
        catalog: GAIA_DR4, release, record: String(dr4),
        match: { method: by, confidence: 1 },
      },
    }
  })
}

export async function loadObject(sql: Sql, id: string) {
  const dr4Source = gaiaDr4SourceOfObjectId(id)
  if (dr4Source !== null) return loadGaiaDr4Object(sql, dr4Source)
  const gaiaSource = gaiaSourceOfObjectId(id)
  if (gaiaSource !== null) return loadGaiaObject(sql, gaiaSource)
  const [objects, records, identifiers, relations] = await Promise.all([
    sql<ObjectRow[]>`
      select o.id, o.canonical_name, o.object_type, o.object_type_catalog_id, o.ra_deg, o.dec_deg,
             o.coord_frame, o.coord_epoch, o.position_catalog_id, p.release_identifier as position_release
      from astronomical_objects o
      left join catalog_releases p on p.id = o.position_release_id
      where o.id = ${id}`,
    sql<RecordRow[]>`
      select r.catalog_id, r.record_key, r.match_method, r.confidence, a.release_identifier as release
      from object_catalog_records r
      left join catalog_releases a on a.catalog_id = r.catalog_id and a.status = 'active'
      where r.object_id = ${id}
      order by r.catalog_id, r.confidence desc, r.record_key`,
    sql<IdentifierRow[]>`
      select i.identifier, i.namespace, i.confidence, i.method, i.source_catalog_id as catalog,
             c.release_identifier as release
      from object_identifiers i
      left join catalog_releases c on c.id = i.source_release_id
      where i.object_id = ${id}
      union all
      select simbad_display_name(s.id), s.namespace, r.confidence, 'simbad_identifier', 'simbad',
             c.release_identifier
      from object_catalog_records r
      -- The case keeps the cast away from other catalogs' keys ('host:...').
      join simbad.ident s on s.oidref = case when r.catalog_id = 'simbad' then r.record_key::bigint end
      left join catalog_releases c on c.id = s.catalog_release_id
      where r.object_id = ${id} and r.catalog_id = 'simbad'`,
    sql<RelationRow[]>`
      select 'orbits' as relation, o.id, o.canonical_name, o.object_type, x.confidence, x.method,
             x.source_catalog_id as catalog, c.release_identifier as release
      from object_relations x
      join astronomical_objects o on o.id = x.related_object_id
      left join catalog_releases c on c.id = x.source_release_id
      where x.object_id = ${id}
      union all
      select 'orbited_by', o.id, o.canonical_name, o.object_type, x.confidence, x.method,
             x.source_catalog_id, c.release_identifier
      from object_relations x
      join astronomical_objects o on o.id = x.object_id
      left join catalog_releases c on c.id = x.source_release_id
      where x.related_object_id = ${id}
      order by 1, 3`,
  ])
  const object = objects[0]
  if (!object) throw new ApiError(404, 'not_found', `No object has id ${id}.`)

  const [read, fromDr4] = await Promise.all([readRecords(sql, records), dr4OfStored(sql, identifiers)])
  const measurements: Measurement[] = [...read.flatMap((r) => r.measurements), ...fromDr4.flatMap((d) => d.measurements)]
  const derived = derivedValues(read.flatMap((r) => r.byRow), fromDr4.flatMap((d) => d.measurements))

  const catalogs = await catalogInfo(sql, [
    ...records.map((r) => r.catalog_id),
    ...identifiers.map((i) => i.catalog),
    ...relations.map((r) => r.catalog),
    ...[object.position_catalog_id, object.object_type_catalog_id].filter((c): c is string => c !== null),
    ...(fromDr4.length ? [GAIA_DR4] : []),
  ])
  const releaseOf = (catalog: string) => catalogs.find((c) => c.id === catalog)?.release ?? null

  return {
    data: {
      id: object.id,
      canonical_name: object.canonical_name,
      object_type: object.object_type,
      object_type_source: object.object_type_catalog_id
        ? { catalog: object.object_type_catalog_id, release: releaseOf(object.object_type_catalog_id) }
        : null,
      position: position(object, read.find((r) => r.record.catalog_id === 'simbad' && r.row)?.row ?? null),
      identifiers: groupIdentifiers([...identifiers, ...fromDr4.map((d) => d.identifier)]),
      relations: relations.map((r) => ({
        relation: r.relation,
        object: { id: r.id, canonical_name: r.canonical_name, object_type: r.object_type },
        confidence: r.confidence,
        method: r.method,
        source: { catalog: r.catalog, release: r.release },
      })),
      measurements,
      derived,
      sources: [
        ...records.map((r) => ({
          catalog: r.catalog_id,
          release: r.release,
          record: recordLabel(r.catalog_id, r.record_key),
          match: { method: r.match_method, confidence: r.confidence },
        })),
        ...fromDr4.map((d) => d.source),
      ],
    },
    catalogs,
  }
}

interface RecordRef {
  catalog_id: string
  record_key: string
  /** The catalog's active release. */
  release: string | null
}

/**
 * Each catalog record's row, read from the catalog's active release, with its measurements.
 * A JMDC record has a row per measurement: `row` is its first, and the measurements are all
 * of them. `byRow` keeps them by row, so a row's values can be read together. The rows of a
 * record's companion tables (SIMBAD's magnitudes) follow, under the same source.
 */
export async function readRecords<R extends RecordRef>(sql: Sql, records: R[]) {
  // One query per table and per companion, for every record read from it, however many
  // objects they belong to.
  const targets = records.map((r) => recordTable(r.catalog_id, r.record_key))
  const keys = new Map<RecordTable, Set<string>>()
  for (const target of targets) {
    if (!target) continue
    let set = keys.get(target.spec)
    if (!set) keys.set(target.spec, set = new Set())
    set.add(target.key)
  }
  const read = new Map(await Promise.all([...keys].map(async ([spec, set]) => {
    const [rows, companions] = await Promise.all([readRecordsOf(sql, spec, [...set]), readCompanionsOf(sql, spec, [...set])])
    return [spec, { rows, companions }] as const
  })))

  return records.map((r, i) => {
    const target = targets[i]
    const source: Source = { catalog: r.catalog_id, release: r.release, record: recordLabel(r.catalog_id, r.record_key) }
    const tables = target && read.get(target.spec)
    if (!target || !tables) return { record: r, row: null, source, byRow: [], measurements: [] }
    const rows = tables.rows.get(target.key) ?? []
    const byRow = [
      ...rows.map((row) => measurementsFrom(target.spec, row, source)),
      ...tables.companions.flatMap((c) => (c.rows.get(target.key) ?? []).map((row) => measurementsFrom(c.spec, row, source))),
    ]
    return { record: r, row: rows[0] ?? null, source, byRow, measurements: byRow.flat() }
  })
}

/**
 * The measurements of several objects, from all their catalog records, keyed by object id,
 * and the catalogs they came from. One query for the records; each record's row is read
 * from its catalog's active release.
 */
export async function measurementsOf(sql: Sql, objectIds: string[]) {
  const byObject = new Map<string, Measurement[]>(objectIds.map((id) => [id, []]))
  if (objectIds.length === 0) return { byObject, catalogs: [] as string[] }
  const fromGaia = await gaiaObjects(sql, objectIds)
  for (const [id, object] of fromGaia) byObject.set(id, gaiaObjectMeasurements(object))
  const records = await sql<(RecordRef & { object_id: string })[]>`
    select r.object_id, r.catalog_id, r.record_key, a.release_identifier as release
    from object_catalog_records r
    left join catalog_releases a on a.catalog_id = r.catalog_id and a.status = 'active'
    where r.object_id in ${sql([...new Set(objectIds)])}
    order by r.catalog_id, r.confidence desc, r.record_key`
  for (const r of await readRecords(sql, records)) byObject.get(r.record.object_id)?.push(...r.measurements)
  return {
    byObject,
    catalogs: [...records.map((r) => r.catalog_id), ...[...fromGaia.values()].map((o) => o.source.catalog)],
  }
}

/** Those of the ids that stand for a Gaia source with no stored object, each with its row and source. */
async function gaiaObjects(sql: Sql, ids: string[]) {
  const sources = [...new Set(ids)].flatMap((id) => {
    const dr4 = gaiaDr4SourceOfObjectId(id)
    if (dr4 !== null) return [{ id, sourceId: dr4, catalog: GAIA_DR4 }]
    const dr3 = gaiaSourceOfObjectId(id)
    return dr3 === null ? [] : [{ id, sourceId: dr3, catalog: GAIA_DR3 }]
  })
  const found = new Map<string, { row: GaiaRow; source: Source; dr4: boolean }>()
  if (sources.length === 0) return found
  const catalogs = await catalogInfo(sql, new Set(sources.map((s) => s.catalog)))
  await Promise.all(sources.map(async ({ id, sourceId, catalog }) => {
    const dr4 = catalog === GAIA_DR4
    const row = await (dr4 ? gaia().dr4(sourceId) : gaia().dr3(sourceId))
    const release = catalogs.find((c) => c.id === catalog)?.release ?? null
    if (row) found.set(id, { row, source: { catalog, release, record: String(sourceId) }, dr4 })
  }))
  return found
}

/** A Gaia-only object's measurements, by its release. */
const gaiaObjectMeasurements = (object: { row: GaiaRow; source: Source; dr4: boolean }) =>
  object.dr4 ? gaiaDr4Measurements(object.row, object.source) : gaiaMeasurements(object.row, object.source)

/** The catalogs a response draws on, with their active release and license. */
export async function catalogInfo(sql: Sql, ids: Iterable<string>): Promise<CatalogInfo[]> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return []
  return sql<CatalogInfo[]>`
    select c.id, c.name, c.provider, r.release_identifier as release, c.license, c.citation, c.homepage_url
    from catalogs c
    left join catalog_releases r on r.catalog_id = c.id and r.status = 'active'
    where c.id in ${sql(unique)}
    order by c.id`
}

/**
 * A Gaia DR4 source that no stored object stands for, as an object's id, name and type: its
 * class columns alone are read for the type (gaiaDr4Type), unless its row was read already.
 */
async function gaiaDr4Object(sourceId: bigint): Promise<ObjectSummary> {
  return gaiaDr4Summary(sourceId, gaiaDr4Type(await gaia().dr4Class(sourceId)))
}

/** An object's id, name and type. */
export async function objectSummary(sql: Sql, id: string): Promise<ObjectSummary> {
  const dr4Source = gaiaDr4SourceOfObjectId(id)
  if (dr4Source !== null) {
    if (!(await gaia().dr4Link(dr4Source))) throw new ApiError(404, 'not_found', `No object has id ${id}.`)
    return gaiaDr4Object(dr4Source)
  }
  const gaiaSource = gaiaSourceOfObjectId(id)
  if (gaiaSource !== null) {
    if (!(await gaia().exists(gaiaSource))) throw new ApiError(404, 'not_found', `No object has id ${id}.`)
    return gaiaSummary(gaiaSource)
  }
  const [row] = await sql<ObjectSummary[]>`
    select id, canonical_name, object_type from astronomical_objects where id = ${id}`
  if (!row) throw new ApiError(404, 'not_found', `No object has id ${id}.`)
  return row
}

/**
 * The positions of several objects, keyed by id, each as `GET /objects/{identifier}` gives
 * it, in one query. An object with no position maps to null.
 */
export async function positionsOf(sql: Sql, ids: string[]): Promise<Map<string, Position | null>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  // The SIMBAD row is the one loadObject reads: the object's best SIMBAD record that has a
  // row in the active release. It is only needed when SIMBAD gave the position.
  const rows = await sql<(PositionRow & { id: string; simbad: Row | null })[]>`
    select o.id, o.ra_deg, o.dec_deg, o.coord_frame, o.coord_epoch, o.position_catalog_id,
           p.release_identifier as position_release,
           case when s.ra is not null then
             json_build_object('ra', s.ra, 'dec', s.dec, 'coo_err_maj', s.coo_err_maj,
               'coo_err_min', s.coo_err_min, 'coo_err_angle', s.coo_err_angle,
               'coo_qual', s.coo_qual, 'coo_bibcode', s.coo_bibcode)
           end as simbad
    from astronomical_objects o
    left join catalog_releases p on p.id = o.position_release_id
    left join lateral (
      select b.ra, b.dec, b.coo_err_maj, b.coo_err_min, b.coo_err_angle, b.coo_qual, b.coo_bibcode
      from object_catalog_records r
      -- The case keeps the cast away from other catalogs' keys ('host:...').
      join simbad.basic b on b.oid = case when r.catalog_id = 'simbad' then r.record_key::bigint end
      where r.object_id = o.id and r.catalog_id = 'simbad' and o.position_catalog_id = 'simbad'
      order by r.confidence desc, r.record_key
      limit 1
    ) s on true
    where o.id in ${sql(unique)}`
  const positions = new Map(rows.map((row) => [row.id, position(row, row.simbad)]))
  for (const [id, object] of await gaiaObjects(sql, unique)) {
    positions.set(id, gaiaPosition(object.row, { catalog: object.source.catalog, release: object.source.release },
      object.dr4 ? DR4_EPOCH : undefined))
  }
  return positions
}

/**
 * The object's position (epoch as a Julian year; null when the source doesn't state it).
 * SIMBAD publishes an error ellipse for its positions, attached when the position is the
 * one read from the object's SIMBAD record, `simbad`.
 */
function position(object: PositionRow, simbad: Row | null): Position | null {
  if (object.ra_deg === null || object.dec_deg === null) return null
  const fromSimbad = object.position_catalog_id === 'simbad' && simbad
    && num(simbad.ra) === object.ra_deg && num(simbad.dec) === object.dec_deg
  const major = fromSimbad ? num(simbad.coo_err_maj) : null
  const minor = fromSimbad ? num(simbad.coo_err_min) : null
  const quality = fromSimbad ? text(simbad.coo_qual) : null
  const ref = fromSimbad ? reference(simbad, { column: 'coo_bibcode', format: 'bibcode' }) : undefined
  return {
    ra: object.ra_deg,
    dec: object.dec_deg,
    unit: 'deg' as const,
    frame: object.coord_frame,
    epoch: object.coord_epoch,
    uncertainty: major === null && minor === null ? null : {
      kind: 'error_ellipse' as const, major, minor,
      angle_deg: fromSimbad ? num(simbad.coo_err_angle) : null, unit: 'mas',
    },
    ...(quality && { quality }),
    ...(ref && { reference: ref }),
    source: object.position_catalog_id
      ? { catalog: object.position_catalog_id, release: object.position_release }
      : null,
  }
}
