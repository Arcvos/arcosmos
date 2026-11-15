// PostgreSQL access for API requests.
//
// Locally the connection string is DATABASE_URL in .dev.vars, pointing at the database
// the ingest jobs load. Once there is a hosted database, a Hyperdrive binding named
// HYPERDRIVE takes precedence and nothing else changes.
import postgres from 'postgres'

export type Sql = postgres.Sql

export interface DatabaseBindings {
  HYPERDRIVE?: Hyperdrive
  DATABASE_URL?: string
}

export function connectionString(env: DatabaseBindings): string | undefined {
  return env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL
}

// postgres.js's own connection failures, by error code.
const CONNECTION_CODES = new Set([
  'CONNECT_TIMEOUT', 'CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH',
])
// Server errors meaning the database can't serve requests at all: connection exceptions
// (08), bad credentials (28), no such database (3D000), and shutdown (57P01-57P03).
const UNAVAILABLE_SQLSTATE = /^(08|28|3D000$|57P0[1-3]$)/

/**
 * Whether an error means the database can't be reached or used, rather than that a query
 * failed. Workers sockets report a refused connection only in the message.
 */
export function databaseUnavailable(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  const code = (err as { code?: unknown }).code
  if (typeof code === 'string' && (CONNECTION_CODES.has(code) || ('severity' in err && UNAVAILABLE_SQLSTATE.test(code)))) {
    return true
  }
  return /cannot connect to the specified address|network connection lost|connection refused/i.test(err.message)
}

/**
 * A client for one request. In Workers a connection belongs to the request that opened
 * it, so clients are never shared; close it with `ctx.waitUntil(sql.end())`.
 */
export function openDatabase(url: string): Sql {
  return postgres(url, {
    max: 5, // a request runs a handful of queries in parallel
    fetch_types: false, // only built-in types are read; saves a round trip per connection
    connect_timeout: 10,
    query_timeout: 15,
    onnotice: () => {},
  })
}
