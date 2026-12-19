// Who may use the dashboard: the accounts in `instructors`, approved by hand with
// `pnpm ingest instructor`. Signing in isn't enough, since a student can do that too, and the
// dashboard gives the answer keys.
import type { Context } from 'hono'
import type { Sql } from '../db.ts'
import { ApiError } from '../v1/envelope.ts'
import type { V1Env } from '../v1/router.ts'
import { requireViewer } from '../v1/session.ts'
import type { Instructor } from './schemas.ts'

export async function findInstructor(sql: Sql, accountId: string): Promise<Instructor | null> {
  const [row] = await sql<Instructor[]>`
    select coalesce(i.shown_name, a.name) as name, i.school
    from instructors i
    join accounts a on a.id = i.account_id
    where i.account_id = ${accountId}`
  return row ?? null
}

/**
 * The account of the signed-in instructor the request is made for. A 401 `sign_in_required`
 * without a live session, a 403 `instructor_required` for anyone else.
 */
export async function requireInstructor(c: Context<V1Env>): Promise<string> {
  const { account } = await requireViewer(c)
  if (!await findInstructor(c.var.dbFresh(), account.id)) {
    throw new ApiError(403, 'instructor_required', 'This account isn\'t an instructor\'s.')
  }
  return account.id
}
