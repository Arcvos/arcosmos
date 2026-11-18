// First-party keys in the request log: the app a first-party key names is recorded, the
// same header from an ordinary key isn't, and a request refused by its rate limit is still
// recorded. Reads the loaded database.
import { afterAll, expect, it, vi } from 'vitest'
import { CLIENT_KEY, TEST_KEY, type FixtureKey } from '../fixture-keys.ts'
import {
  api, apiWithBindings, closeDatabase, database, describeWithDatabase, fakeLimiter, withKey,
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

/** A path no other test asks for, so its records are this test's alone. */
const uniquePath = () => `/catalogs?unique=${crypto.randomUUID()}`

describeWithDatabase('the request log', () => {
  it('records the app a first-party key names', async () => {
    const path = uniquePath()
    const headers = { 'x-arcosmos-app': 'lookup', 'x-arcosmos-visitor': '198.51.100.4' }
    // The unknown query parameter makes it a 400, which is recorded like any other answer.
    expect((await api(`/api/v1${path}`, withKey(CLIENT_KEY, { headers }))).status).toBe(400)
    await vi.waitFor(async () => expect(await recorded(CLIENT_KEY, path)).toEqual([
      { route: '/catalogs', path, status: 400, client_app: 'lookup' },
    ]), { timeout: 10_000, interval: 25 })
  })

  it('ignores the app an ordinary key names', async () => {
    const path = uniquePath()
    expect((await api(`/api/v1${path}`, withKey(TEST_KEY, { headers: { 'x-arcosmos-app': 'lookup' } }))).status).toBe(400)
    await vi.waitFor(async () => expect(await recorded(TEST_KEY, path)).toEqual([
      { route: '/catalogs', path, status: 400, client_app: null },
    ]), { timeout: 10_000, interval: 25 })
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
