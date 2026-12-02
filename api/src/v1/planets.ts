// GET /api/v1/objects/:identifier/planets
//
// The planets known to orbit an object, each with its measurements from every hosted
// catalog. Which planet orbits which star comes from object_relations (the NASA Exoplanet
// Archive's host names, linked by identity sync).
import { z } from '@hono/zod-openapi'
import { apiRoute } from './router.ts'
import type { Sql } from '../db.ts'
import { measurementsOf } from './objects.ts'
import {
  AmbiguousSchema, IdentifierSchema, InvalidRequestSchema, UnknownIdentifierSchema, PlanetsResponseSchema, json, commonErrors,
  type Planet,
} from './schemas.ts'

export const listPlanetsRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}/planets',
  operationId: 'listPlanets',
  tags: ['Objects'],
  summary: 'List the planets an object hosts',
  description:
    'Resolves the identifier as `GET /objects/{identifier}` does, then returns the planets known to orbit '
    + 'that object, ordered by orbital period (planets without one come last, by name). Each planet carries '
    + 'every measurement the hosted catalogs publish for it.\n\n'
    + 'Planets are linked to the host the NASA Exoplanet Archive names for them; the Sun\'s eight come from the '
    + 'Arcosmos Solar System compilation, and each planet\'s `relation` names its catalog. An object with no '
    + 'known planets, including a planet, returns an empty list.',
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({ description: 'The host: a name, designation or object id.', example: 'TRAPPIST-1' }),
    }),
  },
  responses: {
    200: json(PlanetsResponseSchema, 'The planets, possibly none.'),
    300: json(AmbiguousSchema, 'The identifier names several objects equally well. `details.candidates` lists them.'),
    400: json(InvalidRequestSchema, 'The identifier is blank, longer than 200 characters, or has control characters.'),
    404: json(UnknownIdentifierSchema, 'No object is known by the identifier.'),
    ...commonErrors,
  },
})

interface PlanetRow {
  id: string
  canonical_name: string
  object_type: string | null
  confidence: number
  method: string
  catalog: string
  release: string | null
}

export async function loadPlanets(sql: Sql, hostId: string) {
  const planets = await sql<PlanetRow[]>`
    select o.id, o.canonical_name, o.object_type, x.confidence, x.method,
           x.source_catalog_id as catalog, c.release_identifier as release
    from object_relations x
    join astronomical_objects o on o.id = x.object_id
    left join catalog_releases c on c.id = x.source_release_id
    where x.related_object_id = ${hostId} and x.relation = 'orbits'`
  const measured = await measurementsOf(sql, planets.map((p) => p.id))

  const data: Planet[] = planets.map((p) => ({
    id: p.id,
    canonical_name: p.canonical_name,
    object_type: p.object_type,
    relation: { confidence: p.confidence, method: p.method, source: { catalog: p.catalog, release: p.release } },
    measurements: measured.byObject.get(p.id) ?? [],
  }))
  data.sort((a, b) => orbitalPeriod(a) - orbitalPeriod(b)
    || a.canonical_name.localeCompare(b.canonical_name, 'en', { numeric: true }))

  return { data, catalogs: [...planets.map((p) => p.catalog), ...measured.catalogs] }
}

/** The archive's orbital period, for ordering; Infinity when there is none. */
function orbitalPeriod(planet: Planet): number {
  const period = planet.measurements.find((m) => m.quantity === 'orbital_period' && typeof m.value === 'number')
  return typeof period?.value === 'number' ? period.value : Infinity
}
