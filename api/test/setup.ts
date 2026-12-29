// Runs before each test file (vitest.config.ts, setupFiles): makes the file's fixture keys
// (fixture-keys.ts) work.
//
// With the loaded database, the keys are inserted before the file's tests and deleted
// after them, with the usage they were counted. Without one, the key lookup is replaced so the
// fixture keys are found anyway: the contract tests then still get past authentication to
// the checks they make, none of which reads the database.
import { env } from 'cloudflare:workers'
import { afterAll, beforeAll, vi } from 'vitest'
import { openDatabase } from '../src/db.ts'
import { keyDigest, keyPrefix } from '../src/v1/keys.ts'
import { FIXTURE_KEYS, TEST_ACCOUNT_ID, TEST_PLAN } from './fixture-keys.ts'

vi.mock('../src/v1/key-lookup.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/v1/key-lookup.ts')>()
  const { env } = await import('cloudflare:workers')
  if (env.DATABASE_URL) return original
  return {
    ...original,
    // fixture-keys.ts is imported on lookup, not here: it imports keys.ts, which imports
    // this module, so importing it while this factory runs would wait on itself forever.
    findKey: async (_db: unknown, digest: string) => (await import('./fixture-keys.ts')).fixtureRecord(digest),
    untaggedKeys: async () => (await import('./fixture-keys.ts')).fixtureDigests(),
  }
})

const url = env.DATABASE_URL

beforeAll(async () => {
  if (!url) return
  const sql = openDatabase(url)
  try {
    await sql`insert into plans ${sql(TEST_PLAN)}`
    await sql`insert into accounts (id, name, plan_id) values (${TEST_ACCOUNT_ID}, 'Test suite', ${TEST_PLAN.id})`
    for (const key of FIXTURE_KEYS) {
      // A first-party key belongs to no account; any other key belongs to one.
      const account = key.client === null ? TEST_ACCOUNT_ID : null
      await sql`
        insert into api_keys (id, name, prefix, secret_sha256, client, account_id)
        values (${key.id}, 'Test suite', ${keyPrefix(key.secret)}, ${await keyDigest(key.secret)}, ${key.client}, ${account})`
    }
  } finally {
    await sql.end()
  }
})

afterAll(async () => {
  if (!url) return
  const sql = openDatabase(url)
  const ids = FIXTURE_KEYS.map((key) => key.id)
  try {
    // A request is counted after its response, so the last few counts may still be on
    // their way and collide with the deletes. Try again.
    for (let attempt = 1; ; attempt++) {
      try {
        await sql.begin(async (tx) => {
          // The keys' daily counts go with them (on delete cascade).
          await tx`delete from api_keys where id in ${tx(ids)}`
          // The account's usage goes with it (on delete cascade).
          await tx`delete from accounts where id = ${TEST_ACCOUNT_ID}`
          await tx`delete from plans where id = ${TEST_PLAN.id}`
        })
        break
      } catch (err) {
        if (attempt === 5) throw err
        await new Promise((resolve) => setTimeout(resolve, 200 * attempt))
      }
    }
  } finally {
    await sql.end()
  }
})
