// The request log against the database: a first-party key's requests go to Analytics
// Engine and never to api_requests, an ordinary key's go to api_requests with its usage
// (and the app header only first-party keys may send is ignored), and a request refused by
// its rate limit is still recorded. Reads the loaded database. The data points themselves
// are checked in contract/app-requests.test.ts.
import { afterAll, expect, it } from 'vitest'
import { periodOf } from '../../src/v1/period.ts'
import { CLIENT_KEY, TEST_ACCOUNT_ID, TEST_KEY, type FixtureKey } from '../fixture-keys.ts'
import {
  apiWithBindings, closeDatabase, database, describeWithDatabase, fakeDataset, fakeLimiter, withKey,
} from '../helpers.ts'

afterAll(closeDatabase)

interface Recorded {
  route: string
  path: string
  status: number
  client_app: string | null
}

/** The key's requests to `path`, oldest first. */
async function recorded(key: FixtureKey, path: string): Promise<Recorded[]> {
  return database()<Recorded[]>`
    select route, path, status, client_app from api_requests
    where api_key_id = ${key.id} and path = ${path}
    order by requested_at, id`
}

/** TEST_KEY's account's count this month (account_usage). */
async function used(): Promise<number> {
  const [row] = await database()<{ requests: number }[]>`
    select requests::float8 as requests from account_usage
    where account_id = ${TEST_ACCOUNT_ID} and period = ${periodOf(new Date())}`
  return row?.requests ?? 0
}

/** A path no other test asks for, so its records are this test's alone. */
const uniquePath = () => `/catalogs?unique=${crypto.randomUUID()}`

// apiWithBindings waits for the work done after the response, so whatever a request
// writes is in once it returns.
describeWithDatabase('the request log', () => {
  it('records a first-party request in Analytics Engine, not in api_requests', async () => {
    const path = uniquePath()
    const dataset = fakeDataset()
    const headers = { 'x-arcosmos-app': 'lookup', 'x-arcosmos-visitor': '198.51.100.4' }
    // The unknown query parameter makes it a 400, which is recorded like any other answer.
    const { response } = await apiWithBindings(`/api/v1${path}`, withKey(CLIENT_KEY, { headers }), { APP_REQUESTS: dataset })
    expect(response.status).toBe(400)
    expect(dataset.points).toHaveLength(1)
    expect(await recorded(CLIENT_KEY, path)).toEqual([])
  })

  it('records an ordinary key\'s request in api_requests with its usage, ignoring the app it names', async () => {
    const path = uniquePath()
    const dataset = fakeDataset()
    const before = await used()
    const init = withKey(TEST_KEY, { headers: { 'x-arcosmos-app': 'lookup' } })
    const { response } = await apiWithBindings(`/api/v1${path}`, init, { APP_REQUESTS: dataset })
    expect(response.status).toBe(400)
    expect(await recorded(TEST_KEY, path)).toEqual([{ route: '/catalogs', path, status: 400, client_app: null }])
    expect(await used()).toBe(before + 1)
    expect(dataset.points).toEqual([])
  })

  it('records a request refused by its rate limit, with status 429', async () => {
    const path = '/catalogs'
    const before = (await recorded(TEST_KEY, path)).length
    const { response } = await apiWithBindings(`/api/v1${path}`, withKey(TEST_KEY), { RL_FREE: fakeLimiter(false) })
    expect(response.status).toBe(429)
    // apiWithBindings waits for the work done after the response, so the record is in.
    const rows = await recorded(TEST_KEY, path)
    expect(rows.length).toBe(before + 1)
    expect(rows.at(-1)).toEqual({ route: '/catalogs', path, status: 429, client_app: null })
  })
})
