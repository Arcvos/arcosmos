// Student names, for a class whose professor asks for them (lab_classes.names, migration
// 0027). A name is kept with the sitting it was typed for, and only for so long: the answers
// outlive it, as anonymous as any other class's.
import { freshConnectionString, openDatabase, type DatabaseBindings, type Sql } from '../db.ts'

/** How long a name is kept after its student starts. The site says so wherever it asks for one. */
const KEPT = '6 months'

/**
 * Whether a sitting `s` has a name that may still be shown. Once its time is up no answer gives
 * it, whenever the daily deletion gets to it.
 */
export const named = (sql: Sql) => sql`(s.student_id is not null and s.started_at > now() - ${KEPT}::interval)`

/**
 * The Worker's cron trigger, daily (wrangler.jsonc): deletes the names whose time is up. A run
 * that fails is logged, and the next one deletes what it left.
 */
export async function scheduled(_: ScheduledController, env: DatabaseBindings): Promise<void> {
  const url = freshConnectionString(env)
  if (!url) throw new Error('The database is not configured.')
  const sql = openDatabase(url)
  try {
    await sql`
      update lab_sittings set first_name = null, last_name = null, student_id = null
      where student_id is not null and started_at <= now() - ${KEPT}::interval`
  } finally {
    await sql.end()
  }
}
