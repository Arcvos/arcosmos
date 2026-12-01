// GET /api/v1/objects/:identifier/members and /parents
//
// SIMBAD's hierarchy: which objects belong to which, such as a cluster's member stars, a
// multiple system's components or a galaxy group's galaxies. Each link carries SIMBAD's
// membership probability and the paper that established it. The two routes read the same
// links in opposite directions.
import { z } from '@hono/zod-openapi'
import { apiRoute, cursorParam } from './router.ts'
import type { Sql } from '../db.ts'
import { ApiError, bibcodeReference } from './envelope.ts'
import {
  AmbiguousSchema, IdentifierSchema, InvalidRequestSchema, UnknownIdentifierSchema, ObjectSummarySchema, PageSchema,
  ReferenceSchema, SourceSchema, json, commonErrors, targetMetadata,
} from './schemas.ts'

const MAX_LIMIT = 1000
const LIMIT_MESSAGE = `limit must be a whole number from 1 to ${MAX_LIMIT}.`

function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

const HierarchyLinkSchema = z.object({
  object: ObjectSummarySchema,
  membership: z.number().int().nullable().openapi({
    description: 'SIMBAD\'s membership probability, in percent, as published. Null when SIMBAD gives none. '
      + 'A handful of SIMBAD links carry values above 100; they are passed through unchanged.',
    example: 100,
  }),
  reference: orNull(ReferenceSchema).openapi({ description: 'The paper that established the link.' }),
  source: SourceSchema,
}).openapi('HierarchyLink', { description: 'One link in SIMBAD\'s hierarchy, seen from the target.' })

export const HierarchyResponseSchema = z.object({
  data: z.array(HierarchyLinkSchema),
  metadata: z.object({ ...targetMetadata, page: PageSchema }).openapi('HierarchyMetadata'),
}).openapi('HierarchyResponse')

type Direction = 'members' | 'parents'

function hierarchyRoute(direction: Direction) {
  const members = direction === 'members'
  return apiRoute({
    method: 'get',
    path: `/objects/{identifier}/${direction}`,
    operationId: members ? 'listMembers' : 'listParents',
    tags: ['Objects'],
    summary: members ? 'List the objects an object contains' : 'List the objects an object belongs to',
    description:
      (members
        ? 'The objects SIMBAD places inside the target: a cluster\'s stars, a multiple system\'s components, '
          + 'a group\'s galaxies.'
        : 'The objects SIMBAD places the target inside: the cluster, multiple system or group it belongs to.')
      + ' Resolves the identifier as `GET /objects/{identifier}` does. Ordered by membership probability, '
      + 'highest first (links without one last), then by SIMBAD object. Each entry is one published link, '
      + 'so an object that several papers place there appears once per paper (the Pleiades have 30,510 '
      + 'links for about 6,900 objects). An object SIMBAD doesn\'t list returns an empty list.',
    request: {
      params: z.object({
        identifier: IdentifierSchema.openapi({ example: members ? 'Pleiades' : 'alf Cen A' }),
      }),
      query: z.object({
        limit: z.coerce.number<string>({ error: LIMIT_MESSAGE }).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE)
          .max(MAX_LIMIT, LIMIT_MESSAGE).default(100).openapi({ description: 'Links per page.' }),
        cursor: cursorParam(),
      }),
    },
    responses: {
      200: json(HierarchyResponseSchema, 'The links, possibly none.'),
      300: json(AmbiguousSchema, 'The identifier names several objects equally well. `details.candidates` lists them.'),
      400: json(InvalidRequestSchema, 'A parameter is invalid.'),
      404: json(UnknownIdentifierSchema, 'No object is known by the identifier.'),
      ...commonErrors,
    },
  })
}

export const listMembersRoute = hierarchyRoute('members')
export const listParentsRoute = hierarchyRoute('parents')

interface LinkRow {
  /** The other end of the link: the member, or the parent. */
  oid: string
  membership: number | null
  link_bibcode: string | null
  sort_membership: number
  release: string | null
  object_id: string | null
  canonical_name: string | null
  object_type: string | null
}

type After = [membership: number, oid: string, bibcode: string]

export async function loadHierarchy(sql: Sql, targetId: string, direction: Direction,
                                    query: { limit: number; cursor?: string }) {
  const after = query.cursor ? decodeCursor(query.cursor, targetId, direction) : null
  // The target's SIMBAD objects; the case keeps the cast away from other catalogs' keys.
  const targetOids = sql`
    select case when r.catalog_id = 'simbad' then r.record_key::bigint end
    from object_catalog_records r
    where r.object_id = ${targetId} and r.catalog_id = 'simbad'`
  const [self, other] = direction === 'members' ? [sql`h.parent`, sql`h.child`] : [sql`h.child`, sql`h.parent`]

  // About 1% of SIMBAD's hierarchy rows repeat another row exactly; each link is listed once.
  // Links that differ only in membership are separate published values and both stay.
  const links = sql`
    links as (
      select distinct ${other} as other_oid, h.membership, h.link_bibcode, h.catalog_release_id,
             coalesce(h.membership, -1) as sort_membership, coalesce(h.link_bibcode, '') as sort_bibcode
      from simbad.h_link h
      where ${self} in (${targetOids})
    )`

  const [rows, [{ total }]] = await Promise.all([
    sql<LinkRow[]>`
      with ${links},
      page as (
        select * from links
        ${after ? sql`where sort_membership < ${after[0]}::int
                  or (sort_membership = ${after[0]}::int
                      and (other_oid, sort_bibcode) > (${after[1]}::bigint, ${after[2]}::text))` : sql``}
        order by sort_membership desc, other_oid, sort_bibcode
        limit ${query.limit + 1}
      )
      select p.other_oid::text as oid, p.membership, p.link_bibcode, p.sort_membership,
             rel.release_identifier as release, o.id as object_id, o.canonical_name, o.object_type
      from page p
      left join catalog_releases rel on rel.id = p.catalog_release_id
      left join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = p.other_oid::text
      left join astronomical_objects m on m.id = r.object_id
      left join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
      order by p.sort_membership desc, p.other_oid, p.sort_bibcode`,
    sql<{ total: number }[]>`with ${links} select count(*)::int as total from links`,
  ])

  const more = rows.length > query.limit
  const page = more ? rows.slice(0, query.limit) : rows
  const last = page.at(-1)
  const nextCursor = more && last
    ? encodeCursor({ target: targetId, direction, after: [last.sort_membership, last.oid, last.link_bibcode ?? ''] })
    : null

  const data = page.flatMap((row) => {
    // Every SIMBAD object has an Arcosmos object; a missing one means identity sync
    // hasn't run since the SIMBAD harvest, and the link is skipped rather than invented.
    if (!row.object_id || !row.canonical_name) return []
    return [{
      object: { id: row.object_id, canonical_name: row.canonical_name, object_type: row.object_type },
      membership: row.membership,
      reference: bibcodeReference(row.link_bibcode) ?? null,
      source: { catalog: 'simbad', release: row.release },
    }]
  })
  return { data, page: { limit: query.limit, total, next_cursor: nextCursor }, catalogs: ['simbad'] }
}

interface Cursor {
  target: string
  direction: Direction
  after: After
}

function invalidCursor(message: string) {
  return new ApiError(400, 'invalid_request', message, { target: 'query', issues: [{ path: 'cursor', message }] })
}

function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeCursor(text: string, target: string, direction: Direction): After {
  let cursor: Cursor
  try {
    cursor = JSON.parse(atob(text.replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    throw invalidCursor('The cursor is not one this API issued.')
  }
  const [membership, oid, bibcode] = Array.isArray(cursor?.after) ? cursor.after : []
  // Checked to the column types, so an edited cursor is a 400 rather than a SQL error.
  if (typeof membership !== 'number' || !Number.isInteger(membership) || membership < -1 || membership > 2_147_483_647
      || typeof oid !== 'string' || !/^\d{1,19}$/.test(oid) || BigInt(oid) > 9_223_372_036_854_775_807n
      || typeof bibcode !== 'string' || bibcode.length > 200 || bibcode.includes('\u0000')) {
    throw invalidCursor('The cursor is not one this API issued.')
  }
  if (cursor.target !== target || cursor.direction !== direction) {
    throw invalidCursor('The cursor belongs to a different list. Repeat the same identifier and route.')
  }
  return [membership, oid, bibcode]
}
