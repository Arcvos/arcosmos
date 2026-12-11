// Prints the SQL that creates what the OAuth plugins (src/oauth.ts) need and the database
// lacks, as Better Auth's own `auth generate` would, from the options the Worker uses.
// It reads the database to compare (DATABASE_URL from api/.dev.vars) and changes nothing.
//
//   node scripts/oauth-schema.ts > ../db/migrations/00NN_oauth.sql   (then edit by hand)
import { readFileSync } from 'node:fs'
import { getMigrations } from 'better-auth/db/migration'
import postgres from 'postgres'
import { authOptions } from '../src/auth.ts'

function devVar(name: string): string {
  const line = readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8')
    .split(/\r?\n/).find((l) => l.startsWith(`${name}=`))
  if (!line) throw new Error(`${name} is not in api/.dev.vars`)
  return line.slice(name.length + 1).replace(/^"(.*)"$/, '$1')
}

const sql = postgres(devVar('DATABASE_URL'), { max: 1 })
try {
  const options = authOptions(
    { AUTH_URL: 'https://arcosmos.space', BETTER_AUTH_SECRET: 'schema-only', MCP_URL: 'https://api.arcosmos.space/mcp' },
    sql, true)
  const { toBeCreated, toBeAdded, compileMigrations } = await getMigrations(options, { throwOnUnsafe: false })
  console.error(`tables to create: ${toBeCreated.map((t) => t.table).join(', ') || 'none'}`)
  console.error(`tables to change: ${toBeAdded.map((t) => t.table).join(', ') || 'none'}`)
  console.log(await compileMigrations())
} finally {
  await sql.end()
}
