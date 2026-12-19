// A whole run of the monitor (src/index.ts), with its requests, KV and email faked.
import { afterEach, describe, expect, it, vi } from 'vitest'
import monitor from '../src/index.ts'

/** The monitor, run every five minutes, its checks passing unless the site is down. */
function fakeMonitor() {
  const world = { siteUp: true, mailWorks: true, sent: [] as string[] }
  const kv = new Map<string, string>()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith('https://site.test')) return Response.json({ data: [], metadata: { api_version: 'v1' } })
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
      send: async ({ subject }: { subject: string }) => {
        if (!world.mailWorks) throw new Error('no mail')
        world.sent.push(subject)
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
})
