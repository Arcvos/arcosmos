// First-party requests in the request log (usage.ts): each is one data point in Analytics
// Engine, and a dataset that is missing or fails never fails a request. The dataset is
// replaced by a fake that keeps its points. Needs no database: without one, test/setup.ts
// lets the fixture keys through. That they leave api_requests alone is checked against the
// database, in integration/first-party.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InvalidRequestSchema } from '../../src/v1/schemas.ts'
import { NO_APP } from '../../src/v1/usage.ts'
import { CLIENT_KEY, TEST_KEY } from '../fixture-keys.ts'
import { apiWithBindings, expectSchema, fakeDataset, withKey } from '../helpers.ts'

/** A data route with a parameter it doesn't take: a 400 made before any data is read, recorded like any answer. */
const badQuery = () => `/catalogs?unique=${crypto.randomUUID()}`

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a first-party request', () => {
  it('is one data point: the app, then method, route, path and cache, then status and duration', async () => {
    const dataset = fakeDataset()
    const path = badQuery()
    const headers = { 'x-arcosmos-app': 'lookup', 'x-arcosmos-visitor': '198.51.100.4' }
    const { response } = await apiWithBindings(`/api/v1${path}`, withKey(CLIENT_KEY, { headers }), { APP_REQUESTS: dataset })
    expect(response.status).toBe(400)
    // The cache is consulted (MISS) only with a database to read its version from.
    const cache = response.headers.get('x-cache') ?? ''
    expect(dataset.points).toEqual([{ indexes: ['lookup'], blobs: ['GET', '/catalogs', path, cache], doubles: [400, expect.any(Number)] }])
    expect(dataset.points[0].doubles![1]).toBeGreaterThanOrEqual(0)
  })

  it('that names no app is indexed under a placeholder no app label can be', async () => {
    const dataset = fakeDataset()
    await apiWithBindings(`/api/v1${badQuery()}`, withKey(CLIENT_KEY), { APP_REQUESTS: dataset })
    expect(dataset.points.map((p) => p.indexes)).toEqual([[NO_APP]])
  })

  it('isn\'t written for an account route or a path no route matches', async () => {
    const dataset = fakeDataset()
    for (const path of ['/account', '/no-such-route']) {
      const { response } = await apiWithBindings(`/api/v1${path}`, withKey(CLIENT_KEY), { APP_REQUESTS: dataset })
      expect(response.status, path).toBeGreaterThanOrEqual(400)
    }
    expect(dataset.points).toEqual([])
  })
})

describe('an ordinary key\'s request', () => {
  it('writes no data point', async () => {
    const dataset = fakeDataset()
    const init = withKey(TEST_KEY, { headers: { 'x-arcosmos-app': 'lookup' } })
    expect((await apiWithBindings(`/api/v1${badQuery()}`, init, { APP_REQUESTS: dataset })).response.status).toBe(400)
    expect(dataset.points).toEqual([])
  })
})

describe('a dataset that is missing or fails', () => {
  it('never fails the request, and is logged', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const APP_REQUESTS of [undefined, fakeDataset(true)]) {
      const { response, body } = await apiWithBindings(`/api/v1${badQuery()}`, withKey(CLIENT_KEY), { APP_REQUESTS })
      expect(response.status).toBe(400)
      expectSchema(InvalidRequestSchema, body)
    }
    expect(logged.mock.calls.map(([message]) => message)).toEqual(['could not record the request', 'could not record the request'])
  })
})
