// Runs once before a suite on the fixture database (vitest.config.ts): makes sure the database
// is the fixture, loaded whole, from this checkout's file and with its migrations. Anything
// else stops the run, so a suite meant for the fixture never writes its accounts and keys to
// another database, or passes against an old one.
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import postgres from 'postgres'
import type { TestProject } from 'vitest/node'

const DB = join(import.meta.dirname, '../../db')
const LOAD = 'Load it with `pnpm ingest fixture-load`.'

export default async function setup(_project: TestProject): Promise<void> {
  const url = process.env.FIXTURE_DATABASE_URL!
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  try {
    const [{ made }] = await sql<{ made: boolean }[]>`select to_regclass('fixture.loads') is not null as made`
    if (!made) throw new Error(`FIXTURE_DATABASE_URL isn't a fixture database: fixture-load never filled it. ${LOAD}`)
    const [load] = await sql<{ archive_sha256: string; finished: boolean }[]>`
      select archive_sha256, finished_at is not null as finished from fixture.loads`
    if (!load?.finished) throw new Error(`The fixture database's last load didn't finish. ${LOAD}`)
    const archive = createHash('sha256').update(await readFile(join(DB, 'fixture/catalogs.tar.xz'))).digest('hex')
    if (load.archive_sha256 !== archive) throw new Error(`The fixture database was loaded from another version of db/fixture/catalogs.tar.xz. ${LOAD}`)
    const applied = new Set((await sql<{ version: string }[]>`select version from schema_migrations`).map((r) => r.version))
    const pending = (await readdir(join(DB, 'migrations')))
      .filter((f) => f.endsWith('.sql')).map((f) => f.slice(0, -4)).filter((v) => !applied.has(v))
    if (pending.length > 0) throw new Error(`The fixture database lacks ${pending.join(', ')}. ${LOAD}`)
  } finally {
    await sql.end()
  }
}
