// A request's database clients. Every router behind an API key sets them on the context:
// /api/v1 (index.ts) and /classroom (../classroom/index.ts).
import { connectionString, freshConnectionString, openDatabase, type DatabaseBindings, type Sql } from '../db.ts'
import { ApiError } from './envelope.ts'

export interface RequestDatabases {
  /** For catalog reads, which Hyperdrive may cache. */
  db: () => Sql
  /** For keys, usage, accounts and classes, which it must not (db.ts). */
  dbFresh: () => Sql
  /** Whether dbFresh has a database to open. */
  hasFresh: boolean
  /** Whether either client was opened. */
  opened: () => boolean
  close: () => Promise<void>
}

/**
 * Two clients, each opened only if the request needs it (the docs need neither). Close them
 * after the response: in Workers a connection belongs to the request that opened it.
 */
export function requestDatabases(env: DatabaseBindings): RequestDatabases {
  const opened: Sql[] = []
  const client = (url: string | undefined) => {
    let sql: Sql | undefined
    return () => {
      if (!url) throw new ApiError(503, 'unavailable', 'The database is not configured.')
      if (!sql) opened.push(sql = openDatabase(url))
      return sql
    }
  }
  const fresh = freshConnectionString(env)
  return {
    db: client(connectionString(env)),
    dbFresh: client(fresh),
    hasFresh: Boolean(fresh),
    opened: () => opened.length > 0,
    close: async () => { await Promise.all(opened.map((sql) => sql.end())) },
  }
}
