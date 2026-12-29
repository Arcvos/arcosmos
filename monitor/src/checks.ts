// The checks the monitor runs. Each asks one part of production whether it works, the way a
// client would, and says what it found. They take fetch and the analytics binding as
// arguments, so the tests can answer in production's place.

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export interface CheckResult {
  /** The check's name, in alerts and in the probes dataset: `api`, `site`, `object:Mars`, `fresh:simbad`. */
  check: string
  ok: boolean
  /** What was found, in a few words: `HTTP 503 unavailable`, `12 of 140 requests answered 5xx`. */
  detail: string
  /** How long the request took, for the checks that make one. */
  ms?: number
}

/** How long a request may take before the check counts as failed. */
export const TIMEOUT_MS = 20_000

/** The app label the monitor's API requests carry (X-Arcosmos-App), so they can be told apart. */
export const APP_LABEL = 'monitor'

/**
 * The API end to end: a key accepted, the rate limit and quota checked, and PostgreSQL read.
 * The cone is at a random place every time, so the response cache can't answer it.
 */
export function checkApi(apiUrl: string, apiKey: string, fetcher: Fetch, random = Math.random): Promise<CheckResult> {
  const ra = (random() * 360).toFixed(4)
  const dec = (random() * 160 - 80).toFixed(4)
  const url = `${apiUrl}/api/v1/sky/cone?ra=${ra}&dec=${dec}&radius=${encodeURIComponent('1 arcmin')}&limit=5`
  return probe('api', fetcher, url, apiHeaders(apiKey), async (response) => {
    const body = await response.json() as { data?: unknown; metadata?: { api_version?: unknown } }
    return Array.isArray(body.data) && body.metadata?.api_version === 'v1' ? null : 'unexpected body'
  })
}

/** The website rendering an object: the frontend, and its calls to the API over the service binding. */
export function checkSite(siteUrl: string, fetcher: Fetch): Promise<CheckResult> {
  return probe('site', fetcher, `${siteUrl}/apps/lookup?q=Sirius`, {}, async (response) => {
    const page = await response.text()
    // Only a page that found the object starts its title with the name. What follows it is
    // written for search engines, and changes.
    if (/<title>Sirius\b/.test(page)) return null
    // An API error leaves the page a 200, with the error in what its loader sent the browser.
    const message = /error:[^{}]*\{code:"[^"]*",message:"([^"]*)"/.exec(page)?.[1]
    return `the lookup page shows no object${message ? `, and says "${message}"` : ''}`
  })
}

/** Something the API is asked for because of the catalogs its values are read from. */
export interface KnownObject {
  name: string
  /** Under /api/v1. */
  path: string
  /** Catalogs the answer must hold a measurement from. */
  catalogs: readonly string[]
}

/**
 * A few objects that between them read every catalog's record table (checks.test.ts holds the
 * list to the API's). One table out of step with the API, as a release loaded before a column
 * the API now reads, breaks its own objects while everything else works.
 *
 * All are asked every run, not in turn, so each keeps a count of its own failures. It costs
 * next to nothing: the response cache answers until a deploy or an ingest retires its entries,
 * which is when a table can break, and it keeps no errors.
 */
export const KNOWN_OBJECTS: readonly KnownObject[] = [
  { name: 'Mars', path: '/objects/Mars', catalogs: ['solar-system'] },
  { name: 'Betelgeuse', path: '/objects/Betelgeuse', catalogs: ['simbad', 'hipparcos', 'jmdc', 'jsdc', 'literature'] },
  // The archive keeps planets and their stars in tables read apart: a star here, a planet next.
  { name: 'Proxima Centauri', path: '/objects/Proxima%20Centauri', catalogs: ['cns5', 'gcns', 'gaia-dr4', 'nasa-exoplanet-archive'] },
  { name: 'TRAPPIST-1 e', path: '/objects/TRAPPIST-1%20e', catalogs: ['nasa-exoplanet-archive'] },
  // One candidate reads all of its catalog's tables, those with no row for it included.
  { name: 'Gaia-ASOI-00047', path: '/exoplanets/candidates/Gaia-ASOI-00047', catalogs: ['gaia-dr4-exoplanet-candidates'] },
]

/** Whether the API gives an object, with measurements from each catalog it should have them from. */
export async function checkObject(apiUrl: string, apiKey: string, object: KnownObject, fetcher: Fetch): Promise<CheckResult> {
  const result = await probe(`object:${object.name}`, fetcher, `${apiUrl}/api/v1${object.path}`, apiHeaders(apiKey),
    async (response) => {
      const measured = measuredBy((await response.json() as { data?: unknown }).data)
      const missing = object.catalogs.filter((catalog) => !measured.has(catalog))
      return missing.length ? `no measurements from ${missing.join(', ')}` : null
    })
  return { ...result, detail: `${object.name} (${object.catalogs.join(', ')}): ${result.detail}` }
}

/** The catalogs of every measurement in an answer: a candidate's are inside its solutions. */
function measuredBy(value: unknown, found = new Set<string>()): Set<string> {
  if (typeof value !== 'object' || value === null) return found
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'measurements' && Array.isArray(inner)) {
      for (const m of inner as { source?: { catalog?: unknown } }[]) {
        if (typeof m?.source?.catalog === 'string') found.add(m.source.catalog)
      }
    } else measuredBy(inner, found)
  }
  return found
}

/** The catalogs refreshed on a schedule: monthly, by hand (AGENTS.md, Monitoring). */
export const FRESH_CATALOGS = ['simbad', 'nasa-exoplanet-archive'] as const

/** A month between refreshes, and a week to spare. */
export const MAX_AGE_DAYS = 38

/** Whether a catalog refreshed monthly has a release younger than MAX_AGE_DAYS. */
export function checkFreshness(apiUrl: string, apiKey: string, catalog: string, fetcher: Fetch,
                               now: Date): Promise<CheckResult> {
  return probe(`fresh:${catalog}`, fetcher, `${apiUrl}/api/v1/catalogs/${catalog}`, apiHeaders(apiKey),
    async (response) => {
      const body = await response.json() as { data?: { releases?: { id: string; status: string; activated_at: string | null }[] } }
      const active = body.data?.releases?.find((r) => r.status === 'active')
      if (!active?.activated_at) return 'no active release'
      const days = Math.floor((now.getTime() - Date.parse(active.activated_at)) / 86_400_000)
      return days > MAX_AGE_DAYS ? `release ${active.id} is ${days} days old, ${days - MAX_AGE_DAYS} over the limit of ${MAX_AGE_DAYS}` : null
    })
}

/**
 * The API clients, which release as one version (AGENTS.md, The npm packages, Releases): the
 * TypeScript SDK under both its npm names, and the Python SDK on PyPI.
 */
export const NPM_CLIENTS = ['@arcosmos/sdk', 'arcosmos'] as const
export const PYPI_CLIENT = 'arcosmos'

/**
 * How long the registries may disagree. A release reaches npm first, and PyPI once someone
 * approves its publish job, so for a while they differ.
 */
export const SDK_LAG_HOURS = 24

interface Published {
  /** Where, for the detail: `npm @arcosmos/sdk`. */
  where: string
  version: string
  /** When that version was published, as an ISO time. */
  published: string
}

/**
 * Whether npm and PyPI give the API clients the same latest version. It fails once they have
 * differed for SDK_LAG_HOURS, counted from the newest one's publication: a release that
 * stopped half way, or one published to a single registry.
 */
export async function checkSdkVersions(fetcher: Fetch, now: Date): Promise<CheckResult> {
  const check = 'sdk-versions'
  const started = Date.now()
  try {
    const found = await Promise.all([
      ...NPM_CLIENTS.map((name) => npmLatest(name, fetcher)),
      pypiLatest(PYPI_CLIENT, fetcher),
    ])
    const ms = Date.now() - started
    const newest = found.reduce((a, b) => (compareVersions(b.version, a.version) > 0 ? b : a))
    if (found.every((f) => f.version === newest.version)) {
      return { check, ok: true, detail: `${newest.version} on npm and PyPI`, ms }
    }
    const hours = Math.floor((now.getTime() - Date.parse(newest.published)) / 3_600_000)
    const versions = found.map((f) => `${f.where} ${f.version}`).join(', ')
    return {
      check,
      ok: hours < SDK_LAG_HOURS,
      detail: `${versions}: apart for ${hours} h${hours < SDK_LAG_HOURS ? `, under ${SDK_LAG_HOURS}` : ''}`,
      ms,
    }
  } catch (err) {
    return { check, ok: false, detail: errorText(err), ms: Date.now() - started }
  }
}

/** The `latest` version of an npm package, from its registry document. */
async function npmLatest(name: string, fetcher: Fetch): Promise<Published> {
  const where = `npm ${name}`
  const body = await registryJson(`https://registry.npmjs.org/${name.replace('/', '%2F')}`, where, fetcher) as {
    'dist-tags'?: { latest?: string }
    time?: Record<string, string>
  }
  const version = body['dist-tags']?.latest
  const published = version ? body.time?.[version] : undefined
  if (!version || !published) throw new Error(`${where}: no latest version in the registry's answer`)
  return { where, version, published }
}

/** The latest version of a PyPI project (yanked and pre-release versions aside), from its JSON API. */
async function pypiLatest(name: string, fetcher: Fetch): Promise<Published> {
  const where = `PyPI ${name}`
  const body = await registryJson(`https://pypi.org/pypi/${name}/json`, where, fetcher) as {
    info?: { version?: string }
    urls?: { upload_time_iso_8601?: string }[]
  }
  const version = body.info?.version
  // `urls` are the latest version's files; the first upload is when it was published.
  const published = body.urls?.map((u) => u.upload_time_iso_8601).filter((t): t is string => !!t).sort()[0]
  if (!version || !published) throw new Error(`${where}: no latest version in the registry's answer`)
  return { where, version, published }
}

async function registryJson(url: string, where: string, fetcher: Fetch): Promise<unknown> {
  const response = await fetcher(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (response.status !== 200) throw new Error(`${where}: HTTP ${response.status}`)
  return response.json()
}

/** Compares x.y.z versions by number; anything else sorts below them. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number) ?? [-1, -1, -1]
  const [pa, pb] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pa[i] - pb[i]
  return 0
}

/** The Analytics SQL binding, as far as the monitor uses it. */
export type AnalyticsSql = Pick<AnalyticsSQLBinding, 'query'>

/** The window the API's 5xx answers are counted over. */
export const ERROR_WINDOW_MINUTES = 15
/** At least this many 5xx answers, and at least this share of all answers, is failing. */
export const MIN_ERRORS = 10
export const MAX_ERROR_SHARE = 0.05

/**
 * The API's own answers: how many of the data requests it recorded in the last
 * ERROR_WINDOW_MINUTES were 5xx (the requests dataset, `arcosmos_requests`, status in
 * double1). A burst of them fails the check even when the probes above get through.
 */
export async function checkErrors(sql: AnalyticsSql, now: Date): Promise<CheckResult> {
  const start = new Date(now.getTime() - ERROR_WINDOW_MINUTES * 60_000).toISOString()
  try {
    const { data } = await sql.query<{ status: unknown; requests: unknown }>({
      // The SQL API weights COUNT by each row's sample interval itself.
      query: 'SELECT double1 AS status, COUNT(*) AS requests FROM events.analyticsEngine.arcosmos_requests '
        + 'WHERE timestamp >= $start GROUP BY double1',
      params: { start },
    })
    let total = 0
    let errors = 0
    for (const row of data) {
      const requests = Number(row.requests)
      total += requests
      if (Number(row.status) >= 500) errors += requests
    }
    const failing = errors >= MIN_ERRORS && errors >= total * MAX_ERROR_SHARE
    return { check: 'errors', ok: !failing, detail: `${errors} of ${total} requests answered 5xx in ${ERROR_WINDOW_MINUTES} minutes` }
  } catch (err) {
    return { check: 'errors', ok: false, detail: `the requests dataset could not be read: ${errorText(err)}` }
  }
}

function apiHeaders(apiKey: string): RequestInit {
  return { headers: { Authorization: `Bearer ${apiKey}`, 'X-Arcosmos-App': APP_LABEL } }
}

/** One request: failed on an error, a timeout, a status other than 200, or what `inspect` objects to. */
async function probe(check: string, fetcher: Fetch, url: string, init: RequestInit,
                     inspect: (response: Response) => Promise<string | null>): Promise<CheckResult> {
  const started = Date.now()
  try {
    const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
    const ms = Date.now() - started
    if (response.status !== 200) return { check, ok: false, detail: await statusText(response), ms }
    const problem = await inspect(response)
    return { check, ok: problem === null, detail: problem ?? 'HTTP 200', ms }
  } catch (err) {
    return { check, ok: false, detail: errorText(err), ms: Date.now() - started }
  }
}

/** `HTTP 503`, with the API's error code when the body has one: `HTTP 503 unavailable`. */
async function statusText(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: { code?: unknown } }
    if (typeof body.error?.code === 'string') return `HTTP ${response.status} ${body.error.code}`
  } catch { /* not JSON */ }
  return `HTTP ${response.status}`
}

function errorText(err: unknown): string {
  if (err instanceof Error && err.name === 'TimeoutError') return `no answer within ${TIMEOUT_MS / 1000} s`
  return err instanceof Error ? err.message : String(err)
}
