// GET /api/v1/stars/bright
//
// The Hipparcos stars (hipparcos.stars, the 2007 new reduction), brightest first. They
// are what the nearby-stars table lacks: the stars too bright for Gaia, at any distance,
// with a parallax. Each carries its Hipparcos values as published and, derived from them,
// the G, BP - RP and absolute G Gaia would have measured (hipparcos-photometry.ts), so
// that a supergiant can be placed beside the nearby stars' Gaia photometry.
//
// Its distance from the Sun is its object's, as GET /objects gives it (distances.ts), so a
// star is placed where its own page says it is: Hipparcos's parallax only where nothing
// better leads, such as the literature compilation's or SIMBAD's.
//
// A page is an index range scan on Hp; names and the star's row in the nearby-stars table
// are joined to the page only.
//
// The two stars whose Hp is saturated, Sirius and Canopus, take their G from SIMBAD's V
// instead (HP_SATURATED_BELOW), which is read for them alone.
import { z } from '@hono/zod-openapi'
import type { Sql } from '../db.ts'
import { distanceFromSun } from './derived.ts'
import { distancesOf } from './distances.ts'
import { bibcodeReference } from './envelope.ts'
import { GAIA_RELATIONS_BIBCODE, HP_SATURATED_BELOW, PILEUP_BIBCODE, gaiaEstimate } from './hipparcos-photometry.ts'
import { hipparcosColorless, isUndefinedTable, measurementsFrom, num, recordTable, text } from './measurements.ts'
import { invalidQuery, pageParams, symmetric } from './nearby.ts'
import { catalogInfo } from './objects.ts'
import { openEnum } from './open-enums.ts'
import { MAGNITUDE, echoQuantity, parseQuantity, quantityEchoSchema, quantityParam, type Quantity } from './quantities.ts'
import { apiRoute, createRouter, cursorParam } from './router.ts'
import {
  AbsoluteMagnitudeSchema, CatalogSchema, DerivedMagnitudeSchema, DerivedValueSchema, InvalidRequestSchema,
  MagnitudeSchema, ObjectSummarySchema, PageSchema, ParallaxSchema, ReferenceSchema, SourceSchema, StarPositionSchema,
  commonErrors, json, orNull, type DerivedValue,
} from './schemas.ts'

const CATALOG = 'hipparcos'
/** The epoch of every Hipparcos position, as a Julian year. */
const EPOCH = 1991.25

// --- Schemas --------------------------------------------------------------------------

const GaiaEstimateSchema = z.object({
  g_mag: DerivedMagnitudeSchema.extend({
    from: openEnum(['b_v', 'v_i', 'v']).openapi({
      description: 'What G was computed from: `hp_mag` and G - Hp from `b_v` or from `v_i`, whichever gives '
        + 'the smaller uncertainty, or `v`, `v_mag` and G - V from B-V, for a star whose Hp is saturated.',
    }),
  }).openapi({
    description: 'Derived: Gaia G, as `hp_mag` plus G - Hp from the color named in `from`. From B-V: '
      + '`-0.02392 - 0.4069 (B-V) + 0.04569 (B-V)^2 - 0.0452 (B-V)^3`, scatter 0.02417 mag, for '
      + '`-0.25 < B-V < 1.9`; its one sigma also carries the error of B-V through the slope, so it needs a '
      + 'published error. From V-I: `0.01546 - 0.4308 (V-I) - 0.01872 (V-I)^2`, scatter 0.08191 mag, for '
      + '`-0.25 < V-I < 5`; V-I has no published error, so its one sigma is the scatter alone. Hp\'s error is '
      + 'added to either.\n\n'
      + `A star brighter than Hp ${HP_SATURATED_BELOW} (Sirius and Canopus) takes \`v_mag\` plus G - V from B-V `
      + 'instead, and `from` is `v`: Hipparcos\'s detector counted too few of such a star\'s photons, so '
      + `Sirius's Hp is about 0.37 mag too faint (Bohlin 2014, bibcode ${PILEUP_BIBCODE}). G - V is `
      + '`-0.04749 - 0.0124 (B-V) - 0.2901 (B-V)^2 + 0.02008 (B-V)^3`, scatter 0.04772 mag, for '
      + '`-0.4 < B-V < 3.3`, and its one sigma also carries B-V\'s error through the slope and V\'s where SIMBAD '
      + 'gives one. Without a V, or a B-V with an error, such a star keeps the estimate from its Hp.',
  }),
  bp_rp: orNull(DerivedMagnitudeSchema).openapi({
    description: 'Derived: Gaia BP - RP from V-I, `-0.01612 + 1.274 (V-I) - 0.08143 (V-I)^2`, for '
      + '`-0.5 < V-I < 3.5`. Its one sigma is the fit\'s scatter, 0.082 mag. Null outside that range.',
  }),
  absolute_g_mag: orNull(AbsoluteMagnitudeSchema).openapi({
    description: 'Derived: `g_mag - 5 log10(d / 10 pc)` at the star\'s `distance_from_sun`, with one sigma '
      + '`sqrt(sigma_G^2 + (5 / ln(10) * sigma_d / d)^2)`. Its `parallax_uncertainty` is the distance\'s share, '
      + '`5 / ln(10) * sigma_d / d`, which for a distance from a parallax is `5 / ln(10) * sigma_parallax / '
      + 'parallax`. Null where the star has no `distance_from_sun`. No extinction correction.',
  }),
}).openapi('GaiaEstimate', {
  description: 'What Gaia would have measured, estimated from Hipparcos photometry: not Gaia measurements. '
    + 'The relations are Gaia EDR3\'s own fits between the two catalogues (Riello et al. 2021, A&A 649, A3, '
    + `Table C.2, bibcode ${GAIA_RELATIONS_BIBCODE}), each used only inside the color range it was fitted in `
    + '(Table C.1). They describe ordinary stars and M giants; a heavily reddened or peculiar star can lie '
    + 'further off than the stated uncertainty. Use them to place a star beside Gaia photometry, as on a '
    + 'color-magnitude diagram, not as measurements.',
})

const BrightStarSchema = z.object({
  object: orNull(ObjectSummarySchema).openapi({
    description: 'The Arcosmos object with this HIP number, once identity sync has linked one. Request it from '
      + '/objects by id.',
  }),
  hip: z.number().int().openapi({ description: 'The Hipparcos number.', example: 27989 }),
  nearby_star: orNull(z.object({
    catalog: openEnum(['cns5', 'gcns']),
    record: z.string().openapi({ description: 'The CNS5 number, or the Gaia source id.', example: '1474' }),
  })).openapi({
    description: 'The same star\'s row in the nearby-stars table (`GET /stars`), as that table\'s `source` '
      + 'names it, when it is within about 100 pc and listed there. Null otherwise: farther away, or too '
      + 'bright for the catalogs that table is built from.',
  }),
  position: StarPositionSchema.openapi({
    description: 'As published, at epoch J1991.25, converted from radians to degrees.',
  }),
  parallax: ParallaxSchema.openapi({ description: 'Hipparcos\'s, as published. It can be zero or negative.' }),
  distance_from_sun: orNull(DerivedValueSchema).openapi({
    description: 'Derived: the star\'s distance from the Sun in parsecs, the one `GET /objects/{identifier}` gives '
      + 'its `object` in `derived`, with its method and the measurement it came from (see the Object '
      + 'schema\'s `derived`). So it comes from the literature compilation\'s distance or parallax where that '
      + 'gives one, else SIMBAD\'s parallax, else the most precise other one, Gaia DR4\'s included, and Hipparcos\'s '
      + 'own `parallax` above only where nothing comes before it. A star with no `object` takes `1000 / parallax` '
      + 'from its Hipparcos parallax. Each parallax must be at least 5 times its error: null where none is, and '
      + 'no distance is published.',
  }),
  photometry: z.object({
    hp_mag: MagnitudeSchema.openapi({ description: 'The Hipparcos magnitude Hp, with the error of its mean.' }),
    b_v: orNull(MagnitudeSchema).openapi({
      description: 'The color B-V, as published. Null for the 1,143 stars the catalog has no color for (it '
        + 'writes zeros there). `uncertainty` is null where the catalog gives an error of zero.',
    }),
    v_i: orNull(MagnitudeSchema).openapi({
      description: 'The color V-I, as published; the catalog gives no error for it. For many red and variable '
        + 'stars Hipparcos derived it from other colors rather than measured it.',
    }),
    v_mag: orNull(MagnitudeSchema.extend({
      reference: ReferenceSchema.optional().openapi({ description: 'The paper SIMBAD took it from.' }),
      source: SourceSchema,
    })).openapi({
      description: `SIMBAD's Johnson V, as published: what \`gaia_estimate.g_mag\` is computed from where its `
        + `\`from\` is \`v\`. Given so far only for a star whose Hp is saturated (brighter than Hp ${HP_SATURATED_BELOW}), `
        + 'and null for the rest, though more may have it later; null too where SIMBAD has no V. `source` names the '
        + 'SIMBAD object.',
    }),
    gaia_estimate: orNull(GaiaEstimateSchema).openapi({ description: 'Null without a color a relation holds for.' }),
  }),
  source: SourceSchema,
}).openapi('BrightStar', {
  description: 'A Hipparcos star. Its position, parallax, Hp and colors are as the catalog publishes them; '
    + '`distance_from_sun` and `photometry.gaia_estimate` are derived, the distance from the best measurement '
    + 'any catalog gives, as for the star\'s object.',
})

const magnitudeEcho = quantityEchoSchema(MAGNITUDE).nullable()

export const BrightStarsResponseSchema = z.object({
  data: z.array(BrightStarSchema),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    query: z.object({ hp_mag_max: magnitudeEcho }),
    page: PageSchema,
    catalogs: z.array(CatalogSchema),
  }).openapi('BrightStarsMetadata'),
}).openapi('BrightStarsResponse')

type BrightStar = z.infer<typeof BrightStarSchema>

// --- Route ----------------------------------------------------------------------------

const DESCRIPTION = [
  'Lists the Hipparcos stars, brightest first by the Hipparcos magnitude Hp: 117,955 stars, nearly every one '
    + 'visible to the naked eye among them, from the 2007 new reduction of the mission\'s data (van Leeuwen '
    + '2007). `hp_mag_max` keeps the stars at least that bright: `3 mag` gives about 165.',
  '**Why it exists.** The stars that look brightest are mostly luminous and far away: Betelgeuse, Rigel, '
    + 'Antares, Deneb. They saturate Gaia, and lie beyond the nearby-stars table (`GET /stars`, to about 100 pc), '
    + 'so neither has them. Hipparcos measured their parallaxes.',
  '**Published and derived.** Position, parallax, Hp, B-V and V-I are as published. `photometry.gaia_estimate` '
    + 'holds the G, BP - RP and absolute G that Gaia would have measured, estimated from Hp and the colors by Gaia '
    + 'EDR3\'s published relations (see GaiaEstimate), each with its uncertainty. No extinction correction is '
    + 'applied, and at these distances it matters: dust dims and reddens some of these stars by several tenths of '
    + 'a magnitude.',
  '**The two brightest.** Hipparcos saturated on Sirius and Canopus, whose Hp is too faint (Sirius\'s by about '
    + '0.37 mag), so their G is estimated from SIMBAD\'s V instead, given beside it as `photometry.v_mag`.',
  '**Distance.** `distance_from_sun` is the distance `GET /objects/{identifier}` gives the star\'s object, '
    + 'so a star is placed where its own page puts it, with the measurement it came from. Hipparcos\'s parallax '
    + 'is the last resort: the literature compilation\'s choice comes first (Betelgeuse\'s is a 2025 parallax '
    + 'fitted to Hipparcos and radio positions), then SIMBAD\'s parallax, often Gaia\'s or a newer reduction\'s, '
    + 'then the most precise other one. The absolute G is computed at the same distance. Each parallax must be '
    + 'at least 5 times its error, so a star with none has no distance and no absolute G.',
  '**The same star in the nearby-stars table.** A bright star within about 100 pc can be in both. '
    + '`nearby_star` names its row there, so the two lists can be joined without counting a star twice.',
  '**Order.** By Hp, then by HIP number.',
].join('\n\n')

export const brightStarsRoute = apiRoute({
  method: 'get',
  path: '/stars/bright',
  operationId: 'listBrightStars',
  tags: ['Stars'],
  summary: 'List the brightest stars',
  description: DESCRIPTION,
  request: {
    query: z.object({
      hp_mag_max: quantityParam('hp_mag_max', MAGNITUDE, '3 mag').openapi({
        description: 'Upper bound on the Hipparcos magnitude Hp: leaves out the stars fainter than it. A number, '
          + 'which may be negative, and the unit `mag`. Left out, every Hipparcos star is listed.',
      }),
      limit: pageParams.limit,
      cursor: cursorParam('The previous page\'s `metadata.page.next_cursor`, to get the next page. Repeat the same '
        + '`hp_mag_max` with it. Leave it out for the first page.'),
    }),
  },
  responses: {
    200: json(BrightStarsResponseSchema, 'The stars, possibly none.'),
    400: json(InvalidRequestSchema, 'A parameter is invalid: a bound without a unit, or a cursor from another list.'),
    ...commonErrors,
  },
})

type ListQuery = z.infer<typeof brightStarsRoute.request.query>

interface Row {
  HIP: number
  RArad: number
  DErad: number
  Plx: number
  e_Plx: number | null
  Hpmag: number
  e_Hpmag: number | null
  'B-V': number | null
  'e_B-V': number | null
  'V-I': number | null
  release: string | null
  object_id: string | null
  canonical_name: string | null
  object_type: string | null
  nearby_catalog: 'cns5' | 'gcns' | null
  nearby_record: string | null
}

interface Cursor {
  /** The bound the cursor belongs to, in mag, or null. */
  max: number | null
  after: [hp: number, hip: number]
}

export async function listBrightStars(sql: Sql, query: ListQuery) {
  const max = query.hp_mag_max === undefined ? null : parseQuantity(MAGNITUDE, query.hp_mag_max)
  if (query.hp_mag_max !== undefined && !max) throw invalidQuery('hp_mag_max', 'hp_mag_max must be a number and mag.')
  const after = query.cursor ? decodeCursor(query.cursor, max?.canonical ?? null) : null

  const bound = max ? sql`h."Hpmag" <= ${max.canonical}::float8` : sql`true`
  const [rows, [{ total }]] = await Promise.all([
    sql<Row[]>`
      with page as (
        select h."HIP", h."RArad", h."DErad", h."Plx", h."e_Plx", h."Hpmag", h."e_Hpmag",
               h."B-V", h."e_B-V", h."V-I", h.catalog_release_id
        from hipparcos.stars h
        where ${bound} ${after ? sql`and (h."Hpmag", h."HIP") > (${after[0]}::float8, ${after[1]}::int)` : sql``}
        order by h."Hpmag", h."HIP"
        limit ${query.limit + 1}
      )
      select p.*, rel.release_identifier as release,
             o.id as object_id, o.canonical_name, o.object_type,
             ns.source_catalog_id as nearby_catalog, ns.record as nearby_record
      from page p
      left join catalog_releases rel on rel.id = p.catalog_release_id
      left join object_catalog_records r on r.catalog_id = ${CATALOG} and r.record_key = p."HIP"::text
      left join astronomical_objects m on m.id = r.object_id
      left join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
      left join lateral (
        select n.source_catalog_id,
               case when n.source_catalog_id = 'cns5' then n.cns5_id::text else n.gaia_dr3_source_id::text end as record
        from nearby.star_objects so
        join nearby.stars n on n.catalog_release_id = so.catalog_release_id
                           and n.source_catalog_id = so.source_catalog_id and n.source_row = so.source_row
        where so.object_id = o.id
        order by (n.source_catalog_id = 'cns5') desc, so.rank, n.source_row
        limit 1
      ) ns on true
      order by p."Hpmag", p."HIP"`,
    sql<{ total: number }[]>`select count(*)::int as total from hipparcos.stars h where ${bound}`,
  ])

  const more = rows.length > query.limit
  const page = more ? rows.slice(0, query.limit) : rows
  const last = page.at(-1)
  const [distances, vMags] = await Promise.all([
    distancesOf(sql, page.flatMap((r) => (r.object_id ? [r.object_id] : []))),
    saturatedV(sql, page),
  ])
  const data = page.map((row) => star(row, distanceOf(row, distances), (row.object_id && vMags.get(row.object_id)) || null))
  return {
    data,
    query: { hp_mag_max: max && echoQuantity(MAGNITUDE, max as Quantity<'mag'>) },
    page: {
      limit: query.limit,
      total,
      next_cursor: more && last ? encodeCursor({ max: max?.canonical ?? null, after: [last.Hpmag, last.HIP] }) : null,
    },
    catalogs: [
      CATALOG,
      // Most HIP numbers reach an object through SIMBAD's identifiers, which also name it.
      ...(page.some((r) => r.object_id !== null) ? ['simbad'] : []),
      ...(page.some((r) => r.nearby_catalog !== null) ? ['nearby-stars'] : []),
      // Where each distance came from.
      ...data.flatMap((s) => s.distance_from_sun?.inputs.map((m) => m.source.catalog) ?? []),
    ],
  }
}

const DEG_PER_RAD = 180 / Math.PI

/** SIMBAD's V of a star, with where it came from. */
interface SimbadV {
  value: number
  error: number | null
  bibcode: string | null
  oid: string
  release: string | null
}

/**
 * SIMBAD's V of each of the page's stars whose Hp is saturated (HP_SATURATED_BELOW), by
 * object id: from the object's most confident SIMBAD record that has one. None while SIMBAD's
 * magnitudes aren't loaded.
 */
async function saturatedV(sql: Sql, page: Row[]): Promise<Map<string, SimbadV>> {
  const ids = [...new Set(page.flatMap((r) => (r.object_id !== null && r.Hpmag < HP_SATURATED_BELOW ? [r.object_id] : [])))]
  const found = new Map<string, SimbadV>()
  if (ids.length === 0) return found
  const rows = await sql<{ object_id: string; oid: string; flux: unknown; flux_err: unknown; bibcode: unknown; release: string | null }[]>`
    select r.object_id, r.record_key as oid, f.flux, f.flux_err, f.bibcode, a.release_identifier as release
    from object_catalog_records r
    -- The case keeps the cast away from other catalogs' keys.
    join simbad.flux f on f.oidref = case when r.catalog_id = 'simbad' then r.record_key::bigint end
    left join catalog_releases a on a.catalog_id = r.catalog_id and a.status = 'active'
    where r.object_id in ${sql(ids)} and r.catalog_id = 'simbad' and f.filter = 'V'
    order by r.object_id, r.confidence desc, r.record_key`.catch((err: unknown) => {
    if (isUndefinedTable(err)) return []
    throw err
  })
  for (const row of rows) {
    const value = num(row.flux)
    const error = num(row.flux_err)
    if (value === null || found.has(row.object_id)) continue
    found.set(row.object_id, {
      value, error: error !== null && error > 0 ? error : null, bibcode: text(row.bibcode), oid: row.oid, release: row.release,
    })
  }
  return found
}

/**
 * A star's distance from the Sun: its object's, as GET /objects gives it, else, with no
 * object, the one its Hipparcos parallax gives by the same rule.
 */
function distanceOf(row: Row, distances: Map<string, DerivedValue | null>): DerivedValue | null {
  if (row.object_id) return distances.get(row.object_id) ?? null
  const target = recordTable(CATALOG, String(row.HIP))
  if (!target) return null
  const source = { catalog: CATALOG, release: row.release, record: String(row.HIP) }
  return distanceFromSun(measurementsFrom(target.spec, row as unknown as Record<string, unknown>, source), null)
}

function star(row: Row, distance: DerivedValue | null, v: SimbadV | null): BrightStar {
  const colorless = hipparcosColorless(row as unknown as Record<string, unknown>)
  const bV = colorless ? null : row['B-V']
  const vI = colorless ? null : row['V-I']
  // An error of zero beside a color is the catalog's way of giving none.
  const bVError = row['e_B-V'] !== null && row['e_B-V'] > 0 ? row['e_B-V'] : null
  const estimate = gaiaEstimate({
    hp: row.Hpmag, hpError: row.e_Hpmag, bV, bVError, vI,
    distance: distance?.value ?? null, distanceError: distance?.uncertainty?.value ?? null,
    v: v && { value: v.value, error: v.error },
  })
  const derived = (m: { value: number; sigma: number | null }) =>
    ({ value: m.value, unit: 'mag' as const, uncertainty: symmetric(m.sigma) })
  const vReference = bibcodeReference(v?.bibcode)
  return {
    object: row.object_id && row.canonical_name
      ? { id: row.object_id, canonical_name: row.canonical_name, object_type: row.object_type }
      : null,
    hip: row.HIP,
    nearby_star: row.nearby_catalog && row.nearby_record
      ? { catalog: row.nearby_catalog, record: row.nearby_record }
      : null,
    position: { ra: row.RArad * DEG_PER_RAD, dec: row.DErad * DEG_PER_RAD, unit: 'deg', frame: 'ICRS', epoch: EPOCH },
    parallax: { value: row.Plx, unit: 'mas', uncertainty: symmetric(row.e_Plx) },
    distance_from_sun: distance,
    photometry: {
      hp_mag: { value: row.Hpmag, unit: 'mag', uncertainty: symmetric(row.e_Hpmag) },
      b_v: bV === null ? null : { value: bV, unit: 'mag', uncertainty: symmetric(bVError) },
      v_i: vI === null ? null : { value: vI, unit: 'mag', uncertainty: null },
      v_mag: v && {
        value: v.value, unit: 'mag', uncertainty: symmetric(v.error),
        ...(vReference && { reference: vReference }),
        source: { catalog: 'simbad', release: v.release, record: v.oid },
      },
      gaia_estimate: estimate && {
        g_mag: { ...derived(estimate.g), from: estimate.g.from },
        bp_rp: estimate.bpRp && derived(estimate.bpRp),
        absolute_g_mag: estimate.absoluteG && {
          ...derived(estimate.absoluteG),
          parallax_uncertainty: symmetric(estimate.absoluteG.distanceSigma),
        },
      },
    },
    source: { catalog: CATALOG, release: row.release, record: String(row.HIP) },
  }
}

export const brightStars = createRouter()
  .openapi(brightStarsRoute, async (c) => {
    const sql = c.var.db()
    const result = await listBrightStars(sql, c.req.valid('query'))
    return c.json({
      data: result.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        query: result.query,
        page: result.page,
        catalogs: await catalogInfo(sql, result.catalogs),
      },
    }, 200)
  })

// --- Cursors --------------------------------------------------------------------------

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function encodeCursor(cursor: Cursor): string {
  return base64url(new TextEncoder().encode(JSON.stringify(cursor)))
}

function decodeCursor(text: string, max: number | null): Cursor['after'] {
  const invalid = () => invalidQuery('cursor', 'The cursor is not one this API issued.')
  let cursor: Cursor
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    cursor = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))))
  } catch {
    throw invalid()
  }
  if (!cursor || typeof cursor !== 'object' || !Array.isArray(cursor.after) || cursor.after.length !== 2
      || (cursor.max !== null && typeof cursor.max !== 'number')) {
    throw invalid()
  }
  const [hp, hip] = cursor.after
  // Checked to the column types (float8, int4), so an edited cursor is a 400 rather than a SQL error.
  if (typeof hp !== 'number' || !Number.isFinite(hp)
      || typeof hip !== 'number' || !Number.isInteger(hip) || hip < 0 || hip > 2_147_483_647) {
    throw invalid()
  }
  if (cursor.max !== max) {
    throw invalidQuery('cursor', 'The cursor belongs to a different list. Repeat the same hp_mag_max.')
  }
  return [hp, hip]
}
