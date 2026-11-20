// Recorded requests against the database: a first-party key's requests are only data
// points and write nothing to it; an ordinary key's are counted by day, route and status
// (api_usage_daily) with its account's month, and as data points too; and a request refused
// by its rate limit is still counted. Reads the loaded database. The data points themselves
// are checked in contract/requests.test.ts.
import { afterAll, expect, it } from 'vitest'
import { periodOf } from '../../src/v1/period.ts'
import { CLIENT_KEY, TEST_ACCOUNT_ID, TEST_KEY, type FixtureKey } from '../fixture-keys.ts'
import {
  apiWithBindings, closeDatabase, database, describeWithDatabase, fakeDataset, fakeLimiter, withKey,
} from '../helpers.ts'

afterAll(closeDatabase)

/** How many of the key's GET /catalogs requests with `status` are counted, over all days. */
async function counted(key: FixtureKey, status: number): Promise<number> {
  const [row] = await database()<{ n: number }[]>`
    select coalesce(sum(requests), 0)::float8 as n from api_usage_daily
    where api_key_id = ${key.id} and method = 'GET' and route = '/catalogs' and status = ${status}`
  return row.n
}

/** TEST_KEY's account's count this month (account_usage). */
async function used(): Promise<number> {
  const [row] = await database()<{ requests: number }[]>`
    select requests::float8 as requests from account_usage
    where account_id = ${TEST_ACCOUNT_ID} and period = ${periodOf(new Date())}`
  return row?.requests ?? 0
}

/** A query no other test sends: the unknown parameter makes it a 400, recorded like any other answer. */
const badQuery = () => `/catalogs?unique=${crypto.randomUUID()}`

// apiWithBindings waits for the work done after the response, so whatever a request
// writes is in once it returns. Each test file has its own keys, so counts for TEST_KEY
// change only with this file's requests.
describeWithDatabase('a recorded request', () => {
  it('from a first-party key is a data point and nothing in the database', async () => {
    const dataset = fakeDataset()
    const headers = { 'x-arcosmos-app': 'lookup', 'x-arcosmos-visitor': '198.51.100.4' }
    const { response } = await apiWithBindings(`/api/v1${badQuery()}`, withKey(CLIENT_KEY, { headers }), { REQUESTS: dataset })
    expect(response.status).toBe(400)
    expect(dataset.points).toHaveLength(1)
    expect(await counted(CLIENT_KEY, 400)).toBe(0)
  })

  it('from an ordinary key is counted with its account\'s month, and is a data point too', async () => {
    const dataset = fakeDataset()
    const [before, usedBefore] = [await counted(TEST_KEY, 400), await used()]
    const { response } = await apiWithBindings(`/api/v1${badQuery()}`, withKey(TEST_KEY), { REQUESTS: dataset })
    expect(response.status).toBe(400)
    expect(await counted(TEST_KEY, 400)).toBe(before + 1)
    expect(await used()).toBe(usedBefore + 1)
    expect(dataset.points.map((p) => p.indexes)).toEqual([[TEST_KEY.id]])
  })

  it('adds to one row per key, day, route and status, keeping the first and last request', async () => {
    const started = new Date()
    await apiWithBindings(`/api/v1${badQuery()}`, withKey(TEST_KEY), {})
    await apiWithBindings(`/api/v1${badQuery()}`, withKey(TEST_KEY), {})
    const rows = await database()<{ day: string; requests: number; first_at: Date; last_at: Date }[]>`
      select to_char(day, 'YYYY-MM-DD') as day, requests::float8 as requests, first_at, last_at
      from api_usage_daily
      where api_key_id = ${TEST_KEY.id} and method = 'GET' and route = '/catalogs' and status = 400
        and last_at >= ${started}`
    expect(rows).toHaveLength(1)
    const [row] = rows
    expect(row.day).toBe(row.last_at.toISOString().slice(0, 10))
    expect(row.requests).toBeGreaterThanOrEqual(2)
    expect(row.first_at.getTime()).toBeLessThanOrEqual(row.last_at.getTime())
  })

  it('refused by its rate limit is counted with status 429, but not toward the quota', async () => {
    const [before, usedBefore] = [await counted(TEST_KEY, 429), await used()]
    const { response } = await apiWithBindings('/api/v1/catalogs', withKey(TEST_KEY), { RL_FREE: fakeLimiter(false) })
    expect(response.status).toBe(429)
    expect(await counted(TEST_KEY, 429)).toBe(before + 1)
    expect(await used()).toBe(usedBefore)
  })
})
