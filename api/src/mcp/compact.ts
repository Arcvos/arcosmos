// The summaries the MCP tools give in place of the API's full answers. A model reads every
// byte a tool returns, so a summary keeps what answers a question and drops what only a
// program needs: reference URLs, catalog row numbers, repeated release names, and all but
// one value of each quantity. Nothing is rounded: each value is written as published (or as
// the API derived it), with its uncertainty, its catalog and its paper.
//
// Every tool can still return the API's own answer (`detail: "full"`), and get_object can
// return every value of chosen quantities, so nothing a summary leaves out is out of reach.
import type { z } from 'zod'
import type { ExoplanetSearchResponseSchema } from '../v1/exoplanets-schemas.ts'
import type { MatchEntry } from '../v1/match.ts'
import type { ResolveEntry } from '../v1/resolve.ts'
import type {
  Candidate, CatalogInfo, DerivedValue, Measurement, NearbyStar, ObjectResponse, ObjectSummary, Planet, Position,
  Reference, Resolution, Suggestion, Uncertainty,
} from '../v1/schemas.ts'
import type { Star } from '../v1/stars-schemas.ts'
import type { SystemResponseSchema } from '../v1/system.ts'
import type { ConeMatch } from '../v1/cone.ts'

type SystemResponse = z.infer<typeof SystemResponseSchema>
type Exoplanet = z.infer<typeof ExoplanetSearchResponseSchema>['data'][number]

/** Where an object's page on the website is: any object id leads to it. */
export const SITE = 'https://arcosmos.space'

/**
 * The catalogs whose value of a quantity a summary shows first, as the website's lookup
 * does (`CATALOG_ORDER` in the frontend's lookup/facts.tsx); any other catalog after them,
 * in the API's order.
 */
export const CATALOG_ORDER = ['simbad', 'nasa-exoplanet-archive', 'cns5', 'jmdc', 'gcns']

/** At most this many identifiers in an object's summary, names first. */
export const MAX_IDENTIFIERS = 16

/** At most this many other candidates in a summary's resolution. */
const MAX_CANDIDATES = 5

/**
 * Identifier namespaces worth listing after an object's names, most useful first: the
 * designations people search by and the catalogs the API reads.
 */
const KEY_NAMESPACES = [
  'bayer_flamsteed', 'variable_star', 'm', 'ngc', 'ic', 'gj', 'hip', 'hd', 'hr', 'gaia_dr3', 'gaia_dr4', '2mass', 'tic',
  'cns5', 'tyc', 'bd', 'sao', 'wisea', 'ugc', 'pgc', 'leda',
]
/** Namespaces that are names rather than designations. */
const NAME_NAMESPACES = new Set(['display_name', 'name', 'popular_name'])

/** An uncertainty in fewer words: a number is a one-sigma error; otherwise its own fields. */
export type CompactUncertainty =
  | number
  | { plus: number | null; minus: number | null }
  | { p16: number | null; p84: number | null }
  | { major: number | null; minor: number | null; angle_deg: number | null; unit: string }

export function compactUncertainty(u: Uncertainty | null | undefined): CompactUncertainty | undefined {
  if (!u) return undefined
  switch (u.kind) {
    case 'symmetric': return u.value
    case 'asymmetric': return { plus: u.plus, minus: u.minus }
    case 'percentiles': return { p16: u.p16, p84: u.p84 }
    case 'error_ellipse': return { major: u.major, minor: u.minor, angle_deg: u.angle_deg, unit: u.unit }
  }
}

/** A paper as one string: its label and bibcode, or whichever it has. */
export function referenceText(r: Reference | null | undefined): string | undefined {
  if (!r) return undefined
  if (r.label && r.bibcode) return `${r.label} (${r.bibcode})`
  return r.bibcode ?? r.label ?? r.url
}

/** A value as a summary gives it. Fields that are empty are left out. */
export interface CompactValue {
  value: number | string
  unit?: string
  uncertainty?: CompactUncertainty
  limit?: 'upper' | 'lower'
  basis?: string
  quality?: string
  note?: string
  reference?: string
  catalog?: string
  /** How many other values of the quantity the object has, from this or other catalogs. */
  others?: number
}

/** One measurement in fewer words. `catalog: false` leaves the catalog out, where the context names it. */
export function compactValue(m: Measurement, { catalog = true } = {}): CompactValue {
  return {
    value: m.value,
    unit: m.unit ?? undefined,
    uncertainty: compactUncertainty(m.uncertainty),
    limit: m.limit,
    basis: m.basis,
    quality: m.quality,
    note: m.note,
    reference: referenceText(m.reference),
    catalog: catalog ? m.source.catalog : undefined,
  }
}

function catalogRank(m: Measurement): number {
  const i = CATALOG_ORDER.indexOf(m.source.catalog)
  return i === -1 ? CATALOG_ORDER.length : i
}

/** ESA's preferred model value, as gaiaDr4Measurements notes it (and the frontend's format.ts reads it). */
function isPreferred(m: Measurement): boolean {
  return m.note?.includes("ESA's preferred value") ?? false
}

/**
 * One value per quantity, keyed by quantity in the order the API lists them: the first
 * catalog in CATALOG_ORDER, and within it ESA's preferred model value first, then a value
 * with an uncertainty before one without, then the API's order. (The website's lookup
 * leaves out the uncertainty step: its facts never show the quantities it decides, such as
 * JMDC's uniform-disk diameters, whose first row is Pease's of 1931, without an error.)
 * `others` counts the values left out.
 */
export function valuesByQuantity(measurements: Measurement[], options: { catalog?: boolean } = {}): Record<string, CompactValue> {
  const groups = new Map<string, Measurement[]>()
  for (const m of measurements) {
    const group = groups.get(m.quantity)
    if (group) group.push(m)
    else groups.set(m.quantity, [m])
  }
  const values: Record<string, CompactValue> = {}
  for (const [quantity, group] of groups) {
    // A stable sort keeps the API's order among equals.
    const [best] = [...group].sort((a, b) =>
      catalogRank(a) - catalogRank(b)
      || Number(isPreferred(b)) - Number(isPreferred(a))
      || Number(b.uncertainty !== null) - Number(a.uncertainty !== null))
    values[quantity] = { ...compactValue(best, options), others: group.length > 1 ? group.length - 1 : undefined }
  }
  return values
}

/** A distance or other value with a unit, as `{ value, unit, uncertainty }`. */
export function compactDistance(d: { value: number; unit: string; uncertainty: Uncertainty | null } | null | undefined) {
  if (!d) return null
  return { value: d.value, unit: d.unit, uncertainty: compactUncertainty(d.uncertainty) }
}

/** A catalog as a summary lists it: what to cite and under which license. */
export function compactCatalog(c: CatalogInfo) {
  return { id: c.id, name: c.name, release: c.release, license: c.license, citation: c.citation }
}

/** An object named in a summary. */
export function compactObject(o: ObjectSummary | null | undefined) {
  if (!o) return null
  return { id: o.id, name: o.canonical_name, type: o.object_type }
}

export function compactPosition(p: Position | null | undefined) {
  if (!p) return null
  return {
    ra: p.ra,
    dec: p.dec,
    frame: p.frame,
    epoch: p.epoch,
    uncertainty: compactUncertainty(p.uncertainty),
    reference: referenceText(p.reference),
    catalog: p.source?.catalog,
  }
}

function compactCandidate(c: Candidate) {
  return { id: c.id, name: c.canonical_name, type: c.object_type, matched_identifier: c.matched_identifier, citations: c.citations }
}

function compactSuggestion(s: Suggestion) {
  return { id: s.id, name: s.canonical_name, type: s.object_type, similarity: s.similarity }
}

/** How a query found its object, without the parts only a program uses. */
export function compactResolution(r: Resolution) {
  if (r.method === 'object_id') return { query: r.query, by: 'object_id', merged_from: r.merged_from }
  return {
    query: r.query,
    matched_identifier: r.matched_identifier,
    match: r.match,
    chosen_by: r.chosen_by,
    other_candidates: r.other_candidates.length ? r.other_candidates.slice(0, MAX_CANDIDATES).map(compactCandidate) : undefined,
  }
}

/** The identifiers worth listing: every name, then designations by KEY_NAMESPACES. */
export function keyIdentifiers(identifiers: { identifier: string; namespace: string }[]): string[] {
  const rank = (namespace: string) => {
    if (NAME_NAMESPACES.has(namespace)) return -1
    const i = KEY_NAMESPACES.indexOf(namespace)
    return i === -1 ? KEY_NAMESPACES.length : i
  }
  return identifiers
    .filter((i) => rank(i.namespace) < KEY_NAMESPACES.length)
    .sort((a, b) => rank(a.namespace) - rank(b.namespace))
    .slice(0, MAX_IDENTIFIERS)
    .map((i) => i.identifier)
}

function compactDerived(d: DerivedValue) {
  return {
    value: d.value,
    unit: d.unit,
    uncertainty: compactUncertainty(d.uncertainty),
    method: d.method,
    inputs: d.inputs.map((i) => ({
      quantity: i.quantity,
      value: i.value,
      unit: i.unit ?? undefined,
      uncertainty: compactUncertainty(i.uncertainty),
      reference: referenceText(i.reference),
      catalog: i.source.catalog,
    })),
  }
}

/**
 * An object's summary: who it is, where, its names, and one value of each quantity.
 * With `quantities`, every value of those quantities instead of one value of each.
 */
export function objectSummary(answer: ObjectResponse, quantities?: string[]) {
  const o = answer.data
  const wanted = quantities?.length ? new Set(quantities) : null
  const measurements = wanted ? o.measurements.filter((m) => wanted.has(m.quantity)) : o.measurements
  return {
    object: {
      id: o.id,
      name: o.canonical_name,
      type: o.object_type,
      type_from: o.object_type_source?.catalog,
      page: `${SITE}/objects/${o.id}`,
    },
    resolution: compactResolution(answer.metadata.resolution),
    position: compactPosition(o.position),
    identifiers: keyIdentifiers(o.identifiers),
    identifier_count: o.identifiers.length,
    relations: o.relations.map((r) => ({ relation: r.relation, ...compactObject(r.object) })),
    derived: Object.fromEntries(o.derived.map((d) => [d.quantity, compactDerived(d)])),
    ...(wanted
      ? {
          values: Object.fromEntries([...wanted].map((q) => [q, measurements.filter((m) => m.quantity === q).map((m) => compactValue(m))])),
          quantities_available: [...new Set(o.measurements.map((m) => m.quantity))],
        }
      : { values: valuesByQuantity(measurements) }),
    catalogs: answer.metadata.catalogs.map(compactCatalog),
  }
}

function compactPlanet(p: Planet) {
  return { id: p.id, name: p.canonical_name, type: p.object_type, values: valuesByQuantity(p.measurements) }
}

/** A system's summary: its stars and planets, each with one value of each quantity. */
export function systemSummary(answer: SystemResponse) {
  const { system, stars, system_planets } = answer.data
  return {
    target: compactObject(answer.metadata.target),
    found_by: answer.metadata.found_by,
    system: system ? { ...compactObject(system.object), values: valuesByQuantity(system.measurements) } : null,
    stars: stars.map((s) => ({
      ...compactObject(s.object),
      membership: s.membership ?? undefined,
      values: valuesByQuantity(s.measurements),
      planets: s.planets.map(compactPlanet),
    })),
    system_planets: system_planets.map(compactPlanet),
    stars_truncated: answer.metadata.stars_truncated || undefined,
    catalogs: answer.metadata.catalogs.map(compactCatalog),
  }
}

/** A star of the nearby-stars table, as list tools give it. */
export function compactStar(s: NearbyStar | Star) {
  const p = s.photometry
  return {
    // A row identity sync hasn't linked to an object yet has none.
    ...(compactObject(s.object) ?? { id: null }),
    designations: Object.fromEntries(Object.entries(s.designations).filter(([, v]) => v !== null)),
    ra: s.position?.ra,
    dec: s.position?.dec,
    epoch: s.position?.epoch,
    parallax: compactDistance(s.parallax),
    distance: 'distance' in s ? compactDistance(s.distance) : undefined,
    distance_from_sun: compactDistance(s.distance_from_sun),
    planet_count: s.planet_count,
    g_mag: p.g_mag?.value ?? undefined,
    bp_rp: p.bp_rp?.value ?? undefined,
    absolute_g_mag: p.absolute_g_mag?.value ?? undefined,
    g_mag_from_hip: p.g_mag_from_hip?.value ?? undefined,
    catalog: s.source.catalog,
  }
}

/** An object a cone search found. */
export function compactConeMatch(m: ConeMatch) {
  return {
    ...compactObject(m.object),
    separation_arcsec: m.separation.value,
    ra: m.position.ra,
    dec: m.position.dec,
  }
}

/** A planet an exoplanet search found. */
export function compactExoplanet(e: Exoplanet) {
  return {
    name: e.name,
    id: e.object?.id ?? null,
    host: { name: e.host.name, id: e.host.object?.id ?? null },
    system_distance: e.system_distance ? compactValue(e.system_distance, { catalog: false }) : null,
    host_distance: e.host_distance ? compactDerived(e.host_distance) : null,
    values: valuesByQuantity(e.measurements, { catalog: false }),
  }
}

/** One entry of a batch resolve. */
export function compactResolveEntry(e: ResolveEntry) {
  switch (e.status) {
    case 'resolved':
      return {
        query: e.query,
        status: e.status,
        ...compactObject(e.object),
        ra: e.position?.ra,
        dec: e.position?.dec,
        matched_identifier: e.resolution.method === 'identifier' ? e.resolution.matched_identifier : undefined,
        chosen_by: e.resolution.method === 'identifier' ? e.resolution.chosen_by : undefined,
      }
    case 'ambiguous':
      return { query: e.query, status: e.status, candidates: e.candidates.map(compactCandidate) }
    case 'not_found':
      return { query: e.query, status: e.status, suggestions: e.suggestions?.map(compactSuggestion) }
    case 'invalid':
      return { query: e.query, status: e.status, message: e.message }
  }
}

/** One position of a cross-match. */
export function compactMatchEntry(e: MatchEntry) {
  if (e.status !== 'matched') return e
  return {
    query: e.query,
    status: e.status,
    total: e.total,
    matches: e.matches.map((m) => ({
      ...compactObject(m.object),
      separation_arcsec: m.separation.value,
      ra: m.position.ra,
      dec: m.position.dec,
      moved: m.moved ? { ra: m.moved.ra, dec: m.moved.dec, epoch: m.moved.epoch } : undefined,
    })),
  }
}

/** An error's details, with candidates and suggestions in fewer words. */
export function compactErrorDetails(details: unknown): unknown {
  if (!details || typeof details !== 'object') return details
  const d = details as { candidates?: Candidate[]; suggestions?: Suggestion[] }
  return {
    ...details,
    candidates: d.candidates?.map(compactCandidate),
    suggestions: d.suggestions?.map(compactSuggestion),
  }
}
