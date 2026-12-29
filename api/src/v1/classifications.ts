// GET /api/v1/objects/:identifier/classifications, /types and /types/:otype
//
// SIMBAD's object classifications and type vocabulary. SIMBAD assigns an object every type
// the literature and its catalogs give it, each with its origin (simbad.otypes), and picks
// one as the main type (simbad.basic.otype). Its vocabulary (simbad.otypedef) arranges the
// types in a hierarchy. Arcosmos maps SIMBAD types onto its own coarse canonical types with
// the SQL function simbad_object_type (db/migrations/0004_simbad.sql); the mapping is read
// from the database, so these routes always show the one identity sync applies.
import { z } from '@hono/zod-openapi'
import type { Sql } from '../db.ts'
import {
  CANONICAL_TYPES, ClassificationsResponseSchema, TypeResponseSchema, TypesResponseSchema,
  type CanonicalType, type Classification, type ClassificationOrigin, type CurrentTypes, type SimbadType,
  type SimbadTypeRef,
} from './classifications-schemas.ts'
import { ApiError, bibcodeReference } from './envelope.ts'
import { CLASS_PROBABILITY_MIN, GAIA_DR4, isGaiaObjectId } from './gaia-objects.ts'
import { catalogInfo, objectSummary, resolveObject } from './objects.ts'
import { apiRoute, createRouter, resolutionCatalogs } from './router.ts'
import {
  AmbiguousSchema, IdentifierSchema, InvalidRequestSchema, NotFoundSchema, UnknownIdentifierSchema, json, commonErrors,
} from './schemas.ts'

const SIMBAD = 'simbad'

// --- Routes ---------------------------------------------------------------------------

const listClassificationsRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}/classifications',
  operationId: 'listClassifications',
  tags: ['Objects'],
  summary: 'List every type SIMBAD assigns an object',
  description:
    'Every object type SIMBAD assigns the object, each with where it came from. SIMBAD records a type once per '
    + 'origin, so a type can appear more than once: Proxima Centauri is a star (`*`) both by its identifier '
    + '`* alf Cen C` and by a 2022 paper. Each entry gives the type as SIMBAD\'s vocabulary defines it, with its '
    + 'place in SIMBAD\'s hierarchy and the Arcosmos canonical type it maps to, and the origin as SIMBAD publishes '
    + 'it and parsed into an identifier and a paper. `main` marks SIMBAD\'s main type.\n\n'
    + 'Resolves the identifier as `GET /objects/{identifier}` does. `metadata.current_types` gives the object\'s '
    + 'types now: SIMBAD\'s main type, and Arcosmos\'s canonical type with the catalog that set it.\n\n'
    + 'Ordered by SIMBAD\'s hierarchy, as `GET /types` lists it (codes SIMBAD\'s vocabulary doesn\'t define last), '
    + 'then by origin. Each type and origin is listed once: SIMBAD writes a handful of codes with trailing spaces '
    + '(`*  `), which are trimmed, and the few such rows that then repeat another of the object\'s rows exactly '
    + 'are dropped. An object has at most a few dozen classifications, so the list comes whole, without pages. An '
    + 'object SIMBAD doesn\'t list returns an empty list.',
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({ example: 'Proxima Centauri' }),
    }),
  },
  responses: {
    200: json(ClassificationsResponseSchema, 'The classifications, possibly none.'),
    300: json(AmbiguousSchema, 'The identifier names several objects equally well. `details.candidates` lists them.'),
    400: json(InvalidRequestSchema, 'The identifier is blank, longer than 200 characters, or has control characters.'),
    404: json(UnknownIdentifierSchema, 'No object is known by the identifier.'),
    ...commonErrors,
  },
})

const TYPES_DESCRIPTION =
  'Arcosmos sets an object\'s canonical type (`object_type`) from SIMBAD\'s main type for it, mapped as each SIMBAD '
  + 'type\'s `canonical_type` shows, unless another catalog typed the object first: the NASA Exoplanet Archive '
  + 'types its planets `planet`, and CNS5 types the Sun `star`. The mapping is coarse on purpose. It follows the '
  + 'top of SIMBAD\'s hierarchy (a type under `*` maps to `star` unless listed otherwise), and leaves unmapped the '
  + 'candidate types, so that nothing is typed as what it only might be, and the types that say how an object was '
  + 'detected rather than what it is (radio, infrared or X-ray source, and the like).\n\n'
  + 'An object whose main type is a candidate takes the canonical type of what it is a candidate for (the last '
  + 'type in its `path`) when SIMBAD also gives it a confirmed type that maps to the same. Aldebaran\'s main type '
  + 'is `LP?`, a candidate long-period variable, and SIMBAD also types it `*`, so it is a `star`: the doubt is '
  + 'which kind of star, not whether it is one. A planet candidate stays untyped unless SIMBAD also types it a '
  + 'planet.\n\n'
  + 'A Gaia DR4 source that no stored object stands for is typed from Gaia DR4\'s classification: `star` when '
  + `DSC-Combmod's star probability is above ${CLASS_PROBABILITY_MIN}, as Gaia DR3's \`classlabel_dsc\` took a `
  + 'class, and `galaxy` when its quasar or galaxy probability is and ESA\'s candidate table for that class also '
  + 'lists it (a quasar is typed as SIMBAD types `QSO`, under `G`). Otherwise it stays untyped, as a source with '
  + 'no probabilities does, and as a Gaia DR3 source does: the Gaia DR3 subset holds no probabilities. The '
  + 'type\'s catalog is then `gaia-dr4`.'

const listTypesRoute = apiRoute({
  method: 'get',
  path: '/types',
  operationId: 'listTypes',
  tags: ['Types'],
  summary: 'List the object types',
  description:
    'The type vocabulary: Arcosmos\'s canonical types, the values `object_type` takes everywhere in the API, and '
    + 'SIMBAD\'s object types, the codes its classifications use, each with its place in SIMBAD\'s hierarchy and '
    + 'the canonical type it maps to.\n\n' + TYPES_DESCRIPTION,
  responses: {
    200: json(TypesResponseSchema, 'The canonical types and SIMBAD\'s types.'),
    400: json(InvalidRequestSchema, 'A query parameter was given: the route takes none.'),
    ...commonErrors,
  },
})

const getTypeRoute = apiRoute({
  method: 'get',
  path: '/types/{otype}',
  operationId: 'getType',
  tags: ['Types'],
  summary: 'Look up a SIMBAD object type',
  description:
    'One of SIMBAD\'s object types by its code, with its place in SIMBAD\'s hierarchy and the canonical type it '
    + 'maps to, and the types above and below it named.\n\n'
    + 'Codes are case-sensitive. Percent-encode `?` as `%3F` (`/types/WR%3F`, `/types/%3F`); `*` can be sent as '
    + 'it is.',
  request: {
    params: z.object({
      otype: z.string()
        .trim()
        .min(1, 'A type code must not be blank.')
        .max(20, 'A type code must be at most 20 characters.')
        .regex(/^[^\u0000-\u001f\u007f]*$/, 'A type code must not contain control characters.')
        .openapi({ description: 'A SIMBAD type code, as `otype` gives it.', example: 'WR*' }),
    }),
  },
  responses: {
    200: json(TypeResponseSchema, 'The type.'),
    400: json(InvalidRequestSchema, 'The code is blank, longer than 20 characters, or has control characters.'),
    404: json(NotFoundSchema, 'SIMBAD\'s vocabulary has no type with the code.'),
    ...commonErrors,
  },
})

/** What each canonical type covers. Which SIMBAD types map to each is read from the database. */
const CANONICAL_DESCRIPTIONS: Record<CanonicalType, string> = {
  star: 'A star: the SIMBAD types under `*` (Star) not listed under another canonical type. These include '
    + 'main-sequence, evolved, variable, young and high proper-motion stars, white dwarfs, neutron stars and '
    + 'pulsars, and the types under `**` that name a star in a binary (`EB*` eclipsing binary, `SB*` spectroscopic '
    + 'binary, `XB*` X-ray binary, `CV*` cataclysmic binary). CNS5 types the Sun `star`.',
  brown_dwarf: 'A brown dwarf: SIMBAD\'s `BD*`.',
  multiple_star: 'A double or multiple star: SIMBAD\'s `**` itself. The types under it map to `star`.',
  planet: 'A planet: SIMBAD\'s `Pl`, and every planet the NASA Exoplanet Archive lists.',
  star_cluster: 'A star cluster: SIMBAD\'s `Cl*` and the types under it (`GlC` globular, `OpC` open).',
  stellar_association: 'A stellar association: SIMBAD\'s `As*` and the types under it (`MGr` moving group, '
    + '`St*` stellar stream).',
  nebula: 'Interstellar matter: SIMBAD\'s `ISM` and the types under it (clouds, H II regions, supernova remnants, '
    + 'star-forming regions, ...), `PoC` (part of a cloud), and three types SIMBAD files under stars: `PN` '
    + '(planetary nebula), `out` (outflow) and `HH` (Herbig-Haro object).',
  galaxy: 'A galaxy: SIMBAD\'s `G` and the types under it (AGN, quasars, blazars, Seyfert, starburst galaxies, '
    + '...), and `LeG` and `LeQ`, gravitationally lensed images of a galaxy and of a quasar.',
  galaxy_group: 'A group of galaxies: SIMBAD\'s `GrG` and the types under it, `PaG` (pair of galaxies) and `IG` '
    + '(interacting galaxies).',
  galaxy_cluster: 'A cluster of galaxies: SIMBAD\'s `ClG`, `SCG` (supercluster) and `PCG` (protocluster).',
  black_hole: 'A black hole: SIMBAD\'s `BH`.',
  transient: 'A transient event: SIMBAD\'s `SN*` (supernova), `ev` (transient event), `GWE` (gravitational-wave '
    + 'event), `Lev` (microlensing event), `rB` (radio burst) and `gB` (gamma-ray burst).',
}

// --- Reading --------------------------------------------------------------------------

/** A SIMBAD type definition: simbad.otypedef aliased `d`, its columns prefixed `d_`. */
interface DefinitionColumns {
  d_otype: string | null
  d_label: string | null
  d_description: string | null
  d_comment: string | null
  d_is_candidate: number | null
  d_path: string | null
  d_canonical_type: CanonicalType | null
}

function definitionColumns(sql: Sql) {
  return sql`
    d.otype as d_otype, d.label as d_label, d.description as d_description, d.comment as d_comment,
    d.is_candidate as d_is_candidate, d.path as d_path,
    simbad_object_type(d.otype, d.path, d.is_candidate) as d_canonical_type`
}

/** Hierarchy order: each type, then its candidate type, then the types below it. */
function hierarchyOrder(sql: Sql) {
  return sql`d.path collate "C" nulls last, d.is_candidate nulls last, d.otype collate "C"`
}

/** The definition a row joined, or null when the code has none. */
function definition(row: DefinitionColumns): SimbadType | null {
  if (row.d_otype === null) return null
  const path = row.d_path ? row.d_path.split('>').map((code) => code.trim()).filter((code) => code !== '') : []
  const candidate = row.d_is_candidate === 1
  return {
    otype: row.d_otype,
    label: row.d_label ?? row.d_otype,
    description: row.d_description ?? row.d_label ?? row.d_otype,
    comment: row.d_comment,
    candidate,
    candidate_for: candidate ? path.at(-1) ?? null : null,
    path,
    canonical_type: row.d_canonical_type,
  }
}

interface ObjectRow {
  id: string
  canonical_name: string
  object_type: CanonicalType | null
  object_type_catalog_id: string | null
}

interface ClassificationRow extends DefinitionColumns {
  record: string
  otype: string
  origin: string | null
  release: string | null
  main: boolean
  kind: ClassificationOrigin['kind']
  id_published: string | null
  id_display: string | null
  id_namespace: string | null
  bibcode: string | null
}

interface MainTypeRow extends DefinitionColumns {
  record: string
  otype: string | null
  release: string | null
}

/** The object's SIMBAD classifications, its current types, and the catalogs they come from. */
export async function loadClassifications(sql: Sql, id: string) {
  // The object's SIMBAD objects; the case keeps the cast away from other catalogs' keys.
  const simbadOids = sql`
    select case when r.catalog_id = 'simbad' then r.record_key::bigint end
    from object_catalog_records r
    where r.object_id = ${id} and r.catalog_id = 'simbad'`

  const [[stored], rows, mains] = await Promise.all([
    sql<ObjectRow[]>`
      select id, canonical_name, object_type, object_type_catalog_id
      from astronomical_objects where id = ${id}`,
    // SIMBAD's origin text takes a few forms (see ClassificationOriginSchema). The identifier
    // follows 'from id ' (a handful of rows write 'from  id ' or 'from-id-'), and a bibcode
    // ends the text as ' ; bibcode=...'. A few codes carry trailing spaces ('*  '); they are
    // trimmed so they meet their definitions.
    sql<ClassificationRow[]>`
      with assigned as (
        select distinct t.oidref, btrim(t.otype) as otype, t.origin, t.catalog_release_id
        from simbad.otypes t
        where t.oidref in (${simbadOids})
      )
      select a.oidref::text as record, a.otype, a.origin, rel.release_identifier as release,
             coalesce(btrim(b.otype) = a.otype, false) as main,
             case
               when btrim(coalesce(a.origin, '')) = '' then 'unstated'
               when p.identifier is not null then 'identifier'
               when a.origin = 'from basic data' then 'basic_data'
               when a.origin ~ '^(from bibcode)? ; bibcode=[^ ]+$' then 'reference'
               else 'other'
             end as kind,
             p.identifier as id_published, simbad_display_name(p.identifier) as id_display,
             simbad_namespace(p.identifier) as id_namespace, p.bibcode,
             ${definitionColumns(sql)}
      from assigned a
      cross join lateral (
        select case when a.origin ~ '^from( +|-)id( +|-)'
                    then nullif(btrim(regexp_replace(regexp_replace(a.origin, '^from( +|-)id( +|-)', ''),
                                                     ' ; bibcode=[^ ]*$', '')), '')
               end as identifier,
               substring(a.origin from ' ; bibcode=([^ ]+)$') as bibcode
      ) p
      left join simbad.basic b on b.oid = a.oidref
      left join simbad.otypedef d on d.otype = a.otype
      left join catalog_releases rel on rel.id = a.catalog_release_id
      order by ${hierarchyOrder(sql)}, a.otype collate "C", a.oidref, a.origin collate "C"`,
    // Most confident record first, the order identity sync takes the canonical type in.
    sql<MainTypeRow[]>`
      select r.record_key as record, nullif(btrim(b.otype), '') as otype, rel.release_identifier as release,
             ${definitionColumns(sql)}
      from object_catalog_records r
      join simbad.basic b on b.oid = case when r.catalog_id = 'simbad' then r.record_key::bigint end
      left join simbad.otypedef d on d.otype = btrim(b.otype)
      left join catalog_releases rel on rel.id = b.catalog_release_id
      where r.object_id = ${id} and r.catalog_id = 'simbad'
      order by r.confidence desc, r.record_key`,
  ])
  // A Gaia source with no stored object has no SIMBAD record, so no classifications either,
  // but a DR4 source can be typed from Gaia's classification (gaiaDr4Type).
  const gaiaObject = !stored && isGaiaObjectId(id) ? await objectSummary(sql, id) : null
  const object = stored ?? (gaiaObject
    ? { ...gaiaObject, object_type_catalog_id: gaiaObject.object_type ? GAIA_DR4 : null }
    : undefined)
  if (!object) throw new ApiError(404, 'not_found', `No object has id ${id}.`)

  const typeCatalog = object.object_type !== null ? object.object_type_catalog_id : null
  const catalogs = [
    ...(rows.length > 0 || mains.length > 0 ? [SIMBAD] : []),
    ...(typeCatalog ? [typeCatalog] : []),
  ]

  const data: Classification[] = rows.map((row) => ({
    otype: row.otype,
    definition: definition(row),
    main: row.main,
    origin: {
      published: row.origin?.trim() ? row.origin : null,
      kind: row.kind,
      identifier: row.kind === 'identifier' && row.id_published && row.id_display && row.id_namespace
        ? { identifier: row.id_display, published: row.id_published, namespace: row.id_namespace }
        : null,
      reference: bibcodeReference(row.bibcode) ?? null,
    },
    source: { catalog: SIMBAD, release: row.release, record: row.record },
  }))

  return {
    target: { id: object.id, canonical_name: object.canonical_name, object_type: object.object_type },
    data,
    typeCatalog,
    mains: mains.map((row) => ({
      otype: row.otype,
      definition: definition(row),
      source: { catalog: SIMBAD, release: row.release, record: row.record },
    })),
    catalogs,
  }
}

/** SIMBAD's whole vocabulary, in hierarchy order. */
async function loadTypes(sql: Sql): Promise<SimbadType[]> {
  const rows = await sql<DefinitionColumns[]>`
    select ${definitionColumns(sql)} from simbad.otypedef d order by ${hierarchyOrder(sql)}`
  return rows.flatMap((row) => definition(row) ?? [])
}

function ref(type: SimbadType): SimbadTypeRef {
  return { otype: type.otype, label: type.label, description: type.description }
}

const samePath = (a: string[], b: string[]) => a.length === b.length && a.every((code, i) => code === b[i])

function metadata() {
  return { api_version: 'v1' as const, generated_at: new Date().toISOString() }
}

// --- Handlers -------------------------------------------------------------------------

export const classifications = createRouter()
  .openapi(listClassificationsRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const result = await loadClassifications(sql, id)
    const catalogs = await catalogInfo(sql, [...resolutionCatalogs(resolution), ...result.catalogs])
    const typeRelease = catalogs.find((catalog) => catalog.id === result.typeCatalog)?.release ?? null
    const currentTypes: CurrentTypes = {
      canonical: {
        type: result.target.object_type,
        source: result.typeCatalog ? { catalog: result.typeCatalog, release: typeRelease } : null,
      },
      simbad_main: result.mains,
    }
    return c.json({
      data: result.data,
      metadata: { ...metadata(), resolution, target: result.target, current_types: currentTypes, catalogs },
    }, 200)
  })
  .openapi(listTypesRoute, async (c) => {
    const sql = c.var.db()
    const [types, catalogs] = await Promise.all([loadTypes(sql), catalogInfo(sql, [SIMBAD])])
    return c.json({
      data: {
        canonical_types: CANONICAL_TYPES.map((type) => ({
          type,
          description: CANONICAL_DESCRIPTIONS[type],
          simbad_types: types.filter((t) => t.canonical_type === type).map((t) => t.otype),
        })),
        simbad_types: types,
      },
      metadata: { ...metadata(), catalogs },
    }, 200)
  })
  .openapi(getTypeRoute, async (c) => {
    const sql = c.var.db()
    const { otype } = c.req.valid('param')
    const [types, catalogs] = await Promise.all([loadTypes(sql), catalogInfo(sql, [SIMBAD])])
    const type = types.find((t) => t.otype === otype)
    if (!type) {
      throw new ApiError(404, 'not_found', `SIMBAD has no object type "${otype}". GET /types lists them.`)
    }
    const byCode = new Map(types.map((t) => [t.otype, t]))
    // A candidate type has no subtypes of its own, and neither do the types outside the hierarchy.
    const confirmed = type.candidate || type.path.length === 0 ? [] : types.filter((t) => !t.candidate)
    return c.json({
      data: {
        ...type,
        ancestors: type.path.slice(0, -1).flatMap((code) => {
          const ancestor = byCode.get(code)
          return ancestor ? [ref(ancestor)] : []
        }),
        subtypes: confirmed
          .filter((t) => t.path.length === type.path.length + 1 && samePath(t.path.slice(0, -1), type.path))
          .map(ref),
        candidate_types: type.candidate ? [] : types.filter((t) => t.candidate_for === type.otype).map(ref),
      },
      metadata: { ...metadata(), catalogs },
    }, 200)
  })
