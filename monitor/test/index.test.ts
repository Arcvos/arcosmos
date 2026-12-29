// A whole run of the monitor (src/index.ts), with its requests, KV and email faked.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KNOWN_OBJECTS } from '../src/checks.ts'
import monitor from '../src/index.ts'

/** The monitor, run every five minutes, its checks passing unless the site, the API or an object is down. */
function fakeMonitor() {
  const world = { siteUp: true, apiUp: true, objectsDown: [] as string[], mailWorks: true, sent: [] as string[], texts: [] as string[] }
  const kv = new Map<string, string>()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith('https://site.test')) {
      const object = KNOWN_OBJECTS.find((o) => url === `https://api.test/api/v1${o.path}`)
      if (!world.apiUp || (object && world.objectsDown.includes(object.name))) {
        return Response.json({ error: { code: 'unavailable', message: 'The database cannot be reached. Try again shortly.' } }, { status: 503 })
      }
      const data = object ? { measurements: object.catalogs.map((catalog) => ({ source: { catalog } })) } : []
      return Response.json({ data, metadata: { api_version: 'v1' } })
    }
    return world.siteUp ? new Response('<title>Sirius: size, distance and temperature | Arcosmos</title>') : new Response('', { status: 503 })
  })
  const env = {
    API_URL: 'https://api.test', SITE_URL: 'https://site.test', ALERT_FROM: 'monitor@arcosmos.test',
    ARCOSMOS_API_KEY: 'key', ALERT_TO: 'owner@arcosmos.test',
    ANALYTICS_SQL: { query: async () => ({ data: [] }) },
    PROBES: { writeDataPoint() {} },
    STATE: {
      get: async (key: string) => JSON.parse(kv.get(key) ?? 'null'),
      put: async (key: string, value: string) => void kv.set(key, value),
    },
    EMAIL: {
      send: async ({ subject, text }: { subject: string; text: string }) => {
        if (!world.mailWorks) throw new Error('no mail')
        world.sent.push(subject)
        world.texts.push(text)
      },
    },
  }
  let minute = 5
  const tick = async () => {
    await monitor.scheduled!(
      { scheduledTime: Date.UTC(2026, 11, 1, 12, minute) } as ScheduledController, env as never)
    minute += 5
  }
  return { world, tick }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a run of the monitor', () => {
  it('reports an outage whose email failed to send, even once the check passes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { world, tick } = fakeMonitor()
    await tick()
    world.siteUp = false
    await tick()
    world.mailWorks = false
    await tick()
    expect(world.sent).toEqual([])
    world.siteUp = true
    world.mailWorks = true
    await tick()
    expect(world.sent).toEqual(['Arcosmos: site failing; site recovered'])
    await tick()
    expect(world.sent).toHaveLength(1)
  })

  it('emails once when one catalog\'s objects break, and once when they are back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { world, tick } = fakeMonitor()
    await tick()
    world.objectsDown = ['Mars']
    await tick()
    expect(world.sent).toEqual([])
    await tick()
    await tick()
    expect(world.sent).toEqual(['Arcosmos: object:Mars failing'])
    expect(world.texts[0]).toContain('Mars (solar-system): HTTP 503 unavailable')
    world.objectsDown = []
    await tick()
    await tick()
    expect(world.sent).toEqual(['Arcosmos: object:Mars failing', 'Arcosmos: object:Mars recovered'])
  })

  it('reports a second catalog that breaks while the first is still broken', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { world, tick } = fakeMonitor()
    world.objectsDown = ['Mars']
    await tick()
    await tick()
    world.objectsDown = ['Mars', 'TRAPPIST-1 e']
    await tick()
    await tick()
    expect(world.sent).toEqual(['Arcosmos: object:Mars failing', 'Arcosmos: object:TRAPPIST-1 e failing'])
  })

  it('says only that the API is down when it is, not every object', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { world, tick } = fakeMonitor()
    await tick()
    world.apiUp = false
    for (let i = 0; i < 4; i += 1) await tick()
    world.apiUp = true
    await tick()
    expect(world.sent).toEqual(['Arcosmos: api failing', 'Arcosmos: api recovered'])
  })
})
