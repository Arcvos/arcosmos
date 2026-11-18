// The API keys the test suite calls with. Every route needs a key, so `api()` sends
// TEST_KEY unless a request sends its own. CLIENT_KEY is a first-party key, as Arcosmos's
// own apps use, which may create keys and speak for visitors.
//
// Each test file gets its own pair, so files running at once never share a key or a rate
// limit. setup.ts puts them in the database and deletes them, and the requests they made,
// afterwards. Without a database it stands in for the key lookup instead.
import type { KeyRecord } from '../src/v1/key-lookup.ts'
import { generateKey, keyDigest } from '../src/v1/keys.ts'

export interface FixtureKey {
  id: string
  secret: string
  client: string | null
}

const suffix = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('')

/** The account TEST_KEY belongs to: every key that isn't first-party belongs to one. No one is a member. */
export const TEST_ACCOUNT_ID = crypto.randomUUID()

/** An ordinary key. */
export const TEST_KEY: FixtureKey = { id: crypto.randomUUID(), secret: generateKey(), client: null }

/** A first-party client's key. */
export const CLIENT_KEY: FixtureKey = { id: crypto.randomUUID(), secret: generateKey(), client: `test-${suffix}` }

export const FIXTURE_KEYS = [TEST_KEY, CLIENT_KEY]

/** The fixture key with this digest, as the key lookup would return it, for runs without a database. */
export async function fixtureRecord(digest: string): Promise<KeyRecord | undefined> {
  for (const key of FIXTURE_KEYS) {
    if (await keyDigest(key.secret) === digest) return { id: key.id, client: key.client, revoked_at: null }
  }
  return undefined
}
