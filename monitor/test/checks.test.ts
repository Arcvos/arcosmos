import { describe, expect, it, vi } from 'vitest'
import measurementsSource from '../../api/src/v1/measurements.ts?raw'
import { lookupHead } from '../../frontend/src/components/apps/head-text.ts'
import {
  APP_LABEL, ERROR_WINDOW_MINUTES, KNOWN_OBJECTS, MAX_AGE_DAYS, SDK_LAG_HOURS, checkApi, checkErrors, checkFreshness,
  checkObject, checkSdkVersions, checkSite, compareVersions, type AnalyticsSql, type Fetch,
} from '../src/checks.ts'
import brokenMars from './fixtures/mars-broken-2026-12-29.html?raw'

const API = 'https://api.example'
const SITE = 'https://site.example'
const NOW = new Date('2026-12-01T12:00:00Z')

/** A fetch that answers every request with this response, and remembers the requests. */
function answering(response: () => Response) {
  const calls: { url: string; init?: RequestInit }[] = []
  const fetcher: Fetch = async (url, init) => {
    calls.push({ url, init })
    return response()
  }
  return { fetcher, calls }
}

const json = (body: unknown, status = 200) => () => Response.json(body, { status })

describe('checkApi', () => {
  it('searches a cone at a random place with the key and the app label', async () => {
    const { fetcher, calls } = answering(json({ data: [], metadata: { api_version: 'v1' } }))
    const result = await checkApi(API, 'arc_key', fetcher, () => 0.5)
    expect(result).toMatchObject({ check: 'api', ok: true, detail: 'HTTP 200' })
    expect(calls[0].url).toBe(`${API}/api/v1/sky/cone?ra=180.0000&dec=0.0000&radius=1%20arcmin&limit=5`)
    expect(calls[0].init?.headers).toEqual({ Authorization: 'Bearer arc_key', 'X-Arcosmos-App': APP_LABEL })
  })

  it('names the API\'s error code when it fails', async () => {
    const { fetcher } = answering(json({ error: { code: 'unavailable', message: 'down' } }, 503))
    expect(await checkApi(API, 'k', fetcher)).toMatchObject({ ok: false, detail: 'HTTP 503 unavailable' })
  })

  it('fails on a 200 that isn\'t the API\'s envelope', async () => {
    const { fetcher } = answering(json({ hello: 'world' }))
    expect(await checkApi(API, 'k', fetcher)).toMatchObject({ ok: false, detail: 'unexpected body' })
  })

  it('fails on a timeout, saying so', async () => {
    const fetcher: Fetch = async () => { throw new DOMException('timed out', 'TimeoutError') }
    expect(await checkApi(API, 'k', fetcher)).toMatchObject({ ok: false, detail: 'no answer within 20 s' })
  })
})

describe('checkSite', () => {
  // The title as the site writes it, so rewording it can't leave the check failing every run.
  it('passes when the lookup page names Sirius', async () => {
    const { fetcher, calls } = answering(() => new Response(`<html><title>${lookupHead('Sirius', 'star').title} | Arcosmos</title>`))
    expect(await checkSite(SITE, fetcher)).toMatchObject({ check: 'site', ok: true })
    expect(calls[0].url).toBe(`${SITE}/apps/lookup?q=Sirius`)
  })

  it('fails when the page renders without the object', async () => {
    const { fetcher } = answering(() => new Response('<html><title>Star lookup: find any star, exoplanet or galaxy | Arcosmos</title>'))
    expect(await checkSite(SITE, fetcher)).toMatchObject({ ok: false, detail: 'the lookup page shows no object' })
  })

  // Production's /planets/mars on 2026-12-29, less the script Cloudflare adds: the API answered 503, the page 200.
  it('fails on a page that is a 200 but says the API couldn\'t answer, quoting it', async () => {
    const { fetcher } = answering(() => new Response(brokenMars, { status: 200 }))
    expect(await checkSite(SITE, fetcher)).toMatchObject({
      ok: false, detail: 'the lookup page shows no object, and says "The database cannot be reached. Try again shortly."',
    })
  })
})

describe('checkObject', () => {
  const mars = KNOWN_OBJECTS.find((o) => o.name === 'Mars')!
  const from = (...catalogs: string[]) => catalogs.map((catalog) => ({ quantity: 'radius', source: { catalog } }))

  it('asks the API for the object, with the key and the app label', async () => {
    const { fetcher, calls } = answering(json({ data: { measurements: from('solar-system') } }))
    expect(await checkObject(API, 'arc_key', mars, fetcher))
      .toMatchObject({ check: 'object:Mars', ok: true, detail: 'Mars (solar-system): HTTP 200' })
    expect(calls[0].url).toBe(`${API}/api/v1/objects/Mars`)
    expect(calls[0].init?.headers).toEqual({ Authorization: 'Bearer arc_key', 'X-Arcosmos-App': APP_LABEL })
  })

  it('names the object, its catalogs and the error when it fails', async () => {
    const { fetcher } = answering(json({ error: { code: 'unavailable', message: 'The database cannot be reached. Try again shortly.' } }, 503))
    expect(await checkObject(API, 'k', mars, fetcher)).toMatchObject({ ok: false, detail: 'Mars (solar-system): HTTP 503 unavailable' })
  })

  it('fails when a catalog gives it nothing, though the answer lists the catalog', async () => {
    const object = { name: 'X', path: '/objects/X', catalogs: ['simbad', 'jmdc'] }
    const { fetcher } = answering(json({
      data: { measurements: from('simbad'), sources: [{ catalog: 'jmdc' }] }, metadata: { catalogs: [{ id: 'jmdc' }] },
    }))
    expect(await checkObject(API, 'k', object, fetcher)).toMatchObject({ ok: false, detail: 'X (simbad, jmdc): no measurements from jmdc' })
  })

  it('finds a candidate\'s measurements inside its solutions', async () => {
    const object = { name: 'C', path: '/exoplanets/candidates/C', catalogs: ['gaia-dr4-exoplanet-candidates'] }
    const { fetcher } = answering(json({ data: { solutions: [{ measurements: from('gaia-dr4-exoplanet-candidates') }] } }))
    expect(await checkObject(API, 'k', object, fetcher)).toMatchObject({ ok: true })
  })

  // Read as text: importing the API's module would bring its types into this package.
  it('asks for an object from every catalog with a record table in the API', () => {
    const body = /export function recordTable\([\s\S]*?\n\}/.exec(measurementsSource)![0]
    const catalogs = [...body.matchAll(/case (?:'([^']+)'|(\w+)):/g)]
      .map(([, id, constant]) => id ?? new RegExp(`const ${constant} = '([^']+)'`).exec(measurementsSource)![1])
    expect(catalogs).toContain('solar-system')
    expect(catalogs.filter((id) => !KNOWN_OBJECTS.some((o) => o.catalogs.includes(id)))).toEqual([])
  })
})

describe('checkFreshness', () => {
  const catalog = (activatedDaysAgo: number) => json({
    data: {
      releases: [
        { id: 'new', status: 'active', activated_at: new Date(NOW.getTime() - activatedDaysAgo * 86_400_000).toISOString() },
        { id: 'old', status: 'superseded', activated_at: '2020-01-01T00:00:00Z' },
      ],
    },
  })

  it('passes while the active release is younger than the limit', async () => {
    const { fetcher, calls } = answering(catalog(MAX_AGE_DAYS))
    expect(await checkFreshness(API, 'k', 'simbad', fetcher, NOW)).toMatchObject({ check: 'fresh:simbad', ok: true })
    expect(calls[0].url).toBe(`${API}/api/v1/catalogs/simbad`)
  })

  it('fails once it is older, naming the release and its age', async () => {
    const { fetcher } = answering(catalog(MAX_AGE_DAYS + 1))
    expect(await checkFreshness(API, 'k', 'simbad', fetcher, NOW))
      .toMatchObject({ ok: false, detail: `release new is ${MAX_AGE_DAYS + 1} days old, 1 over the limit of ${MAX_AGE_DAYS}` })
  })
})

describe('checkErrors', () => {
  const analytics = (rows: { status: number; requests: number | string }[]) => {
    const query = vi.fn(async () => ({ data: rows, rows: rows.length, statistics: {} }))
    return { sql: { query } as unknown as AnalyticsSql, query }
  }

  it('counts 5xx answers over the window, from the requests dataset', async () => {
    const { sql, query } = analytics([{ status: 200, requests: 90 }, { status: 404, requests: '5' }, { status: 503, requests: 5 }])
    expect(await checkErrors(sql, NOW)).toEqual({
      check: 'errors', ok: true, detail: `5 of 100 requests answered 5xx in ${ERROR_WINDOW_MINUTES} minutes`,
    })
    const [request] = query.mock.calls[0] as unknown as [{ query: string; params: { start: string } }]
    expect(request.query).toContain('events.analyticsEngine.arcosmos_requests')
    expect(request.params.start).toBe('2026-12-01T11:45:00.000Z')
  })

  it('fails on enough of them, and a large enough share', async () => {
    const { sql } = analytics([{ status: 200, requests: 100 }, { status: 500, requests: 12 }])
    expect(await checkErrors(sql, NOW)).toMatchObject({ ok: false })
  })

  it('passes on a few among many: 10 of 1,000 is under 5%', async () => {
    const { sql } = analytics([{ status: 200, requests: 990 }, { status: 500, requests: 10 }])
    expect(await checkErrors(sql, NOW)).toMatchObject({ ok: true })
  })

  it('fails when the dataset can\'t be read, so a broken query doesn\'t pass silently', async () => {
    const sql = { query: async () => { throw new Error('no such dataset') } } as unknown as AnalyticsSql
    expect(await checkErrors(sql, NOW))
      .toMatchObject({ ok: false, detail: 'the requests dataset could not be read: no such dataset' })
  })
})

describe('checkSdkVersions', () => {
  const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()

  /** npm and PyPI answering with these latest versions, each published so many hours ago. */
  function registries(npm: { version: string; hours: number }, pypi: { version: string; hours: number },
                      status: Record<string, number> = {}) {
    const calls: string[] = []
    const fetcher: Fetch = async (url) => {
      calls.push(url)
      if (status[url]) return new Response('down', { status: status[url] })
      if (url.startsWith('https://registry.npmjs.org/')) {
        return Response.json({ 'dist-tags': { latest: npm.version }, time: { '0.0.1': hoursAgo(9999), [npm.version]: hoursAgo(npm.hours) } })
      }
      return Response.json({ info: { version: pypi.version }, urls: [{ upload_time_iso_8601: hoursAgo(pypi.hours) }, { upload_time_iso_8601: hoursAgo(pypi.hours - 0.5) }] })
    }
    return { fetcher, calls }
  }

  it('passes when npm\'s two names and PyPI are one version', async () => {
    const { fetcher, calls } = registries({ version: '0.1.1', hours: 30 }, { version: '0.1.1', hours: 29 })
    expect(await checkSdkVersions(fetcher, NOW)).toMatchObject({ check: 'sdk-versions', ok: true, detail: '0.1.1 on npm and PyPI' })
    expect(calls.sort()).toEqual([
      'https://pypi.org/pypi/arcosmos/json',
      'https://registry.npmjs.org/@arcosmos%2Fsdk',
      'https://registry.npmjs.org/arcosmos',
    ])
  })

  it('passes while PyPI is behind for less than a day, as during a release', async () => {
    const { fetcher } = registries({ version: '0.1.1', hours: 3 }, { version: '0.1.0', hours: 200 })
    expect(await checkSdkVersions(fetcher, NOW)).toMatchObject({
      ok: true, detail: `npm @arcosmos/sdk 0.1.1, npm arcosmos 0.1.1, PyPI arcosmos 0.1.0: apart for 3 h, under ${SDK_LAG_HOURS}`,
    })
  })

  it('fails once they have been apart for a day, counted from the newest', async () => {
    const { fetcher } = registries({ version: '0.1.1', hours: SDK_LAG_HOURS }, { version: '0.1.0', hours: 200 })
    expect(await checkSdkVersions(fetcher, NOW)).toMatchObject({
      ok: false, detail: `npm @arcosmos/sdk 0.1.1, npm arcosmos 0.1.1, PyPI arcosmos 0.1.0: apart for ${SDK_LAG_HOURS} h`,
    })
  })

  it('fails when PyPI is ahead, which the release order should never allow', async () => {
    const { fetcher } = registries({ version: '0.1.9', hours: 500 }, { version: '0.1.10', hours: 48 })
    expect(await checkSdkVersions(fetcher, NOW)).toMatchObject({ ok: false, detail: expect.stringContaining('apart for 48 h') })
  })

  it('fails, naming the registry, when one can\'t be read', async () => {
    const { fetcher } = registries({ version: '0.1.1', hours: 1 }, { version: '0.1.1', hours: 1 },
      { 'https://pypi.org/pypi/arcosmos/json': 503 })
    expect(await checkSdkVersions(fetcher, NOW)).toMatchObject({ ok: false, detail: 'PyPI arcosmos: HTTP 503' })
  })

  it('compares versions by number', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.2.0b1', '0.1.0')).toBeLessThan(0)
  })
})
