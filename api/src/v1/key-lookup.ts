// Finding the key a request presents, by its hash. A module of its own so the tests can
// stand in for the database when there is none (test/setup.ts).
import type { Sql } from '../db.ts'

export interface KeyRecord {
  id: string
  /** The first-party client the key belongs to, such as `arcosmos-web`; null for most keys. */
  client: string | null
  revoked_at: Date | null
}

/** The key whose SHA-256 is `digest`, revoked or not, or undefined when there is none. */
export async function findKey(db: () => Sql, digest: string): Promise<KeyRecord | undefined> {
  const [row] = await db()<KeyRecord[]>`
    select id, client, revoked_at from api_keys where secret_sha256 = ${digest}`
  return row
}
