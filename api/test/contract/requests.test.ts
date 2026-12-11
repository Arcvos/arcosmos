// Every recorded request's detail (usage.ts): one data point in Analytics Engine, for a
// customer's key and a first-party key alike, and a dataset that is missing or fails never
// fails a request. The dataset is replaced by a fake that keeps its points. Needs no
// database: without one, test/setup.ts lets the fixture keys through. The counts a
// customer's request adds in the database are checked in integration/first-party.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InvalidRequestSchema } from '../../src/v1/schemas.ts'
import { CLIENT_KEY, TEST_ACCOUNT_ID, TEST_KEY } from '../fixture-keys.ts'
import { apiWithBindings, expectSchema, fakeDataset, withKey } from '../helpers.ts'

/** A data route with a parameter it doesn't take: a 400 made before any data is read, recorded like any answer. */
const badQuery = () => `/catalogs?unique=${crypto.randomUUID()}`

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a recorded request', () => {
  it('is one data point: the key, then method, route, path, cache, app, account and via, then status and duration', async () => {
    const dataset = fakeDataset()
    const path = badQuery()
    const { response } = await apiWithBindings(`/api/v1${path}`, withKey(TEST_KEY), { REQUESTS: dataset })
    expect(response.status).toBe(400)
    // The cache is consulted (MISS) only with a database to read its version from.
    const cache = response.headers.get('x-cache') ?? ''
    expect(dataset.points).toEqual([{
      indexes: [TEST_KEY.id],
      blobs: ['GET', '/catalogs', path, cache, '', TEST_ACCOUNT_ID, ''],
      doubles: [400, expect.any(Number)],
    }])
    expect(dataset.points[0].doubles![1]).toBeGreaterThanOrEqual(0)
  })

  it('from a first-party key names its app and no account', async () => {
    const dataset = fakeDataset()
    const headers = { 'x-arcosmos-app': 'lookup', 'x-arcosmos-visitor': '198.51.100.4' }
    await apiWithBindings(`/api/v1${badQuery()}`, withKey(CLIENT_KEY, { headers }), { REQUESTS: dataset })
    expect(dataset.points.map((p) => [p.indexes, p.blobs?.slice(4)])).toEqual([[[CLIENT_KEY.id], ['lookup', '', '']]])
  })

  it('names no app when a first-party key names none, nor for an ordinary key that sends one', async () => {
    const dataset = fakeDataset()
    const headers = { 'x-arcosmos-app': 'lookup' }
    await apiWithBindings(`/api/v1${badQuery()}`, withKey(CLIENT_KEY), { REQUESTS: dataset })
    await apiWithBindings(`/api/v1${badQuery()}`, withKey(TEST_KEY, { headers }), { REQUESTS: dataset })
    expect(dataset.points.map((p) => p.blobs?.[4])).toEqual(['', ''])
  })
})

describe('no data point', () => {
  it('is written for an account route or a path no route matches', async () => {
    const dataset = fakeDataset()
    for (const path of ['/account', '/no-such-route']) {
      const { response } = await apiWithBindings(`/api/v1${path}`, withKey(CLIENT_KEY), { REQUESTS: dataset })
      expect(response.status, path).toBeGreaterThanOrEqual(400)
    }
    expect(dataset.points).toEqual([])
  })
})

describe('a dataset that is missing or fails', () => {
  it('never fails the request, and is logged', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const REQUESTS of [undefined, fakeDataset(true)]) {
      const { response, body } = await apiWithBindings(`/api/v1${badQuery()}`, withKey(CLIENT_KEY), { REQUESTS })
      expect(response.status).toBe(400)
      expectSchema(InvalidRequestSchema, body)
    }
    // Only the recording is asked about: without a database, as in CI, the response cache
    // also logs that it has no data version, and serves the request anyway.
    const recording = logged.mock.calls.map(([message]) => message).filter((m) => m !== 'response cache: no data version')
    expect(recording).toEqual(['could not record the request', 'could not record the request'])
  })
})
