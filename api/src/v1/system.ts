// GET /api/v1/objects/:identifier/system
//
// A star or planet's whole system in one response: the multiple-star system it belongs to
// (when SIMBAD records one), each star in it with its measurements and planets, and any
// planets orbiting the system as a whole. It composes what /objects, /planets and
// /members already read: SIMBAD's hierarchy for the stars, object_relations for planets.
import { z } from '@hono/zod-openapi'
import type { Sql } from '../db.ts'
import { ApiError, bibcodeReference } from './envelope.ts'
import { measurementsOf, objectSummary } from './objects.ts'
import { openEnum } from './open-enums.ts'
import { loadPlanets } from './planets.ts'
import { apiRoute } from './router.ts'
import {
  AmbiguousSchema, IdentifierSchema, InvalidRequestSchema, MeasurementSchema, UnknownIdentifierSchema, ObjectSummarySchema,
  PlanetSchema, ReferenceSchema, json, commonErrors, targetMetadata, type Measurement, type ObjectSummary, type Planet,
} from './schemas.ts'

/** Most multiple systems have a handful of stars; a root with more is listed in part. */
const MAX_STARS = 50
/** Objects a system can be built around: a star, or a system of them. */
const STELLAR = new Set(['star', 'brown_dwarf', 'multiple_star'])

function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

const SystemStarSchema = z.object({
  object: ObjectSummarySchema,
  membership: z.number().int().nullable().openapi({
    description: 'SIMBAD\'s membership probability for the star in the system, in percent, as published. '
      + 'Null for a single star, or when SIMBAD gives none.',
  }),
  reference: orNull(ReferenceSchema).openapi({ description: 'The paper that places the star in the system. Null for a single star.' }),
  measurements: z.array(MeasurementSchema),
  planets: z.array(PlanetSchema).openapi({ description: 'Planets that orbit this star, ordered by orbital period.' }),
}).openapi('SystemStar', { description: 'One star of the system, with its measurements and planets.' })

const NotASystemSchema = z.object({
  error: z.object({ code: z.literal('not_a_system'), message: z.string() }),
}).openapi('NotASystemError')

export const SystemResponseSchema = z.object({
  data: z.object({
    system: orNull(z.object({
      object: ObjectSummarySchema,
      measurements: z.array(MeasurementSchema),
    }).openapi('StarSystem', {
      description: 'The object SIMBAD uses for the system: a multiple-star object, or the star its components are filed under.',
    })).openapi({
      description: 'The system the stars belong to. Null for a single star.',
    }),
    stars: z.array(SystemStarSchema).openapi({
      description: 'The system\'s stars, by membership then name; a single star when there is no system.',
    }),
    system_planets: z.array(PlanetSchema).openapi({
      description: 'Planets that orbit the system as a whole: circumbinary planets, or planets the NASA '
        + 'Exoplanet Archive lists under the system\'s name rather than one of its stars.',
    }),
  }),
  metadata: z.object({
    ...targetMetadata,
    found_by: openEnum(['target', 'host_star', 'parent']).openapi({
      description: 'How the system was reached from the target: `target` (it is the star or the system), '
        + '`host_star` (it is a planet, so its host star was used), `parent` (it is a star that SIMBAD places '
        + 'in a stellar object, the system). A planet whose host is in a system gives `host_star`.',
    }),
    stars_truncated: z.boolean().openapi({
      description: `True when the system has more than ${MAX_STARS} stars and only the first ${MAX_STARS} are listed.`,
    }),
  }).openapi('SystemMetadata'),
}).openapi('SystemResponse')

export const getSystemRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}/system',
  operationId: 'getSystem',
  tags: ['Objects'],
  summary: 'An object\'s star system',
  description:
    'Resolves the identifier as `GET /objects/{identifier}` does and returns the whole system around it: the '
    + 'multiple-star system it belongs to, if SIMBAD records one, each star in it with its measurements and '
    + 'planets, and planets that orbit the system as a whole.\n\n'
    + '**How the system is found.** A planet stands for the star it orbits. The system is then the stellar object '
    + 'SIMBAD\'s hierarchy places that star in (a multiple-star object first, then the highest membership), or '
    + 'else the star itself when SIMBAD lists stellar components under it or types it as a multiple star (alpha '
    + 'Cen, a spectroscopic binary with A and B under it, is one). Otherwise it is a single star.\n\n'
    + '**What it covers.** Stars come from SIMBAD\'s hierarchy, one level deep: a component that is itself a '
    + 'multiple system is one entry, and a companion SIMBAD doesn\'t link is missing (Proxima is not under alpha '
    + 'Cen, nor Sirius B under Sirius). When SIMBAD files a companion under the brighter star rather than under a '
    + 'system object, that star is the `system` and its planets are `system_planets`. A system can have no listed '
    + 'stars, only planets (Kepler-16). Planets come from the NASA Exoplanet Archive\'s host names, and the Sun\'s '
    + 'from the Arcosmos Solar System compilation, which gives their radii but no orbits yet. Galaxies, '
    + 'clusters and other non-stellar objects are a 422 `not_a_system`.',
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({ example: 'TRAPPIST-1 e' }),
    }),
  },
  responses: {
    200: json(SystemResponseSchema, 'The system.'),
    300: json(AmbiguousSchema, 'The identifier names several objects equally well. `details.candidates` lists them.'),
    400: json(InvalidRequestSchema, 'The identifier is blank, longer than 200 characters, or has control characters.'),
    404: json(UnknownIdentifierSchema, 'No object is known by the identifier.'),
    422: json(NotASystemSchema, 'The object is not a star, brown dwarf, multiple-star system or planet.'),
    ...commonErrors,
  },
})

type SystemStar = z.infer<typeof SystemStarSchema>

interface MemberRow extends ObjectSummary {
  membership: number | null
  link_bibcode: string | null
}

/** An object's SIMBAD oids, for hierarchy lookups. The case keeps the cast away from other keys. */
const simbadOids = (sql: Sql, objectId: string) => sql`
  select case when r.catalog_id = 'simbad' then r.record_key::bigint end
  from object_catalog_records r
  where r.object_id = ${objectId} and r.catalog_id = 'simbad'`

/**
 * The stars, brown dwarfs and multiple systems SIMBAD places inside an object, one entry
 * per object with the highest membership any paper gives it. Planets, which SIMBAD also
 * lists as children, are left to object_relations.
 */
function stellarMembers(sql: Sql, objectId: string) {
  return sql<MemberRow[]>`
    select o.id, o.canonical_name, o.object_type,
           max(h.membership) as membership,
           (array_agg(h.link_bibcode order by h.membership desc nulls last, h.link_bibcode))[1] as link_bibcode
    from simbad.h_link h
    join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = h.child::text
    join astronomical_objects m on m.id = r.object_id
    join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
    where h.parent in (${simbadOids(sql, objectId)}) and o.object_type in ${sql([...STELLAR])}
    group by o.id, o.canonical_name, o.object_type
    order by max(h.membership) desc nulls last, o.canonical_name, o.id
    limit ${MAX_STARS + 1}`
}

export async function loadSystem(sql: Sql, targetId: string) {
  const target = await objectSummary(sql, targetId)

  // A planet stands for the star it orbits.
  const [host] = await sql<ObjectSummary[]>`
    select o.id, o.canonical_name, o.object_type
    from object_relations x
    join astronomical_objects m on m.id = x.related_object_id
    join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
    where x.object_id = ${targetId} and x.relation = 'orbits'
    order by x.confidence desc
    limit 1`
  const star = host ?? target
  let foundBy: 'target' | 'host_star' | 'parent' = host ? 'host_star' : 'target'

  const [{ hosts_planets }] = await sql<{ hosts_planets: boolean }[]>`
    select exists (select 1 from object_relations where related_object_id = ${star.id} and relation = 'orbits') as hosts_planets`
  if (!STELLAR.has(star.object_type ?? '') && !hosts_planets) {
    const what = star.object_type ? star.object_type.replace(/_/g, ' ') : 'an object of unknown type'
    throw new ApiError(422, 'not_a_system',
      `${star.canonical_name} is ${star.object_type ? `a ${what}` : what}. /system covers stars, brown dwarfs, `
      + 'multiple-star systems and their planets.')
  }

  // The system: the stellar object SIMBAD places the star in (a multiple-star object first,
  // then the highest membership), else the star itself when SIMBAD gives it stellar
  // components or types it as a multiple star.
  const [parent] = await sql<ObjectSummary[]>`
    select o.id, o.canonical_name, o.object_type
    from simbad.h_link h
    join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = h.parent::text
    join astronomical_objects m on m.id = r.object_id
    join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
    where h.child in (${simbadOids(sql, star.id)}) and o.object_type in ${sql([...STELLAR])}
    order by (o.object_type = 'multiple_star') desc, h.membership desc nulls last, o.canonical_name, o.id
    limit 1`
  let root: ObjectSummary | null = null
  let members: MemberRow[] = []
  if (parent) {
    root = parent
    if (foundBy === 'target') foundBy = 'parent'
    members = await stellarMembers(sql, root.id)
  } else {
    members = await stellarMembers(sql, star.id)
    if (members.length > 0 || star.object_type === 'multiple_star') root = star
  }
  const truncated = members.length > MAX_STARS
  const starRows: MemberRow[] = root
    ? members.slice(0, MAX_STARS)
    : [{ ...star, membership: null, link_bibcode: null }]

  const [measured, planetLists, rootPlanets] = await Promise.all([
    measurementsOf(sql, [...starRows.map((s) => s.id), ...(root ? [root.id] : [])]),
    Promise.all(starRows.map((s) => loadPlanets(sql, s.id))),
    root ? loadPlanets(sql, root.id) : Promise.resolve({ data: [] as Planet[], catalogs: [] as string[] }),
  ])

  const stars: SystemStar[] = starRows.map((s, i) => ({
    object: { id: s.id, canonical_name: s.canonical_name, object_type: s.object_type },
    membership: s.membership,
    reference: bibcodeReference(s.link_bibcode) ?? null,
    measurements: measured.byObject.get(s.id) ?? [] as Measurement[],
    planets: planetLists[i].data,
  }))

  return {
    data: {
      system: root ? { object: root, measurements: measured.byObject.get(root.id) ?? [] } : null,
      stars,
      system_planets: rootPlanets.data,
    },
    target,
    foundBy,
    truncated,
    catalogs: [
      ...measured.catalogs, ...planetLists.flatMap((p) => p.catalogs), ...rootPlanets.catalogs,
      ...(root ? ['simbad'] : []),
    ],
  }
}
