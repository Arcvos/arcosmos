// /account: deleting an account, for Arcosmos's website alone and the person themselves.
//
// It can't be undone, so it asks for more than any other route:
// - the website's own key, never a customer's or an app's token (not in /api/v1 or its docs);
// - the session of the account's owner, started within SIGNED_IN_WITHIN_MINUTES, so a browser
//   left signed in isn't enough;
// - their email address, typed;
// - no plan that Stripe may still charge for (deletion.ts).
import { Hono } from 'hono'
import type { Context } from 'hono'
import { billingStripe } from '../billing/stripe.ts'
import { body } from '../classroom/validate.ts'
import type { Sql } from '../db.ts'
import { requestDatabases } from '../v1/databases.ts'
import { ApiError } from '../v1/envelope.ts'
import { answerError } from '../v1/errors.ts'
import { authenticate } from '../v1/keys.ts'
import { rateLimit } from '../v1/rate-limit.ts'
import type { V1Env } from '../v1/router.ts'
import { requireViewer } from '../v1/session.ts'
import { deletePerson, standingOf } from './deletion.ts'
import { DeletionSchema, type DeletionPlan, type DeletionPreview } from './schemas.ts'

/** Where the root app mounts it. */
export const ACCOUNT_BASE = '/account'

/** How long after signing in a person may delete their account without signing in again. */
export const SIGNED_IN_WITHIN_MINUTES = 60

/** The signed-in person, who must own the account. */
async function requireOwner(c: Context<V1Env>) {
  const viewer = await requireViewer(c)
  if (viewer.account.role !== 'owner') throw new ApiError(403, 'forbidden', 'Only the account\'s owner may delete it.')
  return viewer
}

/**
 * Whether the request's session is a recent sign-in. A session is extended as it's used, but
 * keeps the time it was made. Its token is the cookie's part before the signature, which
 * requireViewer has checked.
 */
async function signedInRecently(c: Context<V1Env>, sql: Sql, user: string): Promise<boolean> {
  const token = decodeURIComponent(c.var.apiKey?.session ?? '').split('.')[0]
  const [recent] = await sql`
    select 1 from auth_session
    where token = ${token} and user_id = ${user}
      and created_at > now() - make_interval(mins => ${SIGNED_IN_WITHIN_MINUTES})`
  return Boolean(recent)
}

const router = new Hono<V1Env>()

router.use('*', async (c, next) => {
  const databases = requestDatabases(c.env)
  c.set('db', databases.db)
  c.set('dbFresh', databases.dbFresh)
  c.set('apiKey', null)
  try {
    await next()
  } finally {
    if (databases.opened()) c.executionCtx.waitUntil(databases.close())
  }
})
router.use('*', authenticate)
router.use('*', async (c, next) => {
  if (!c.var.apiKey?.client) throw new ApiError(403, 'forbidden', 'Only Arcosmos\'s website may call this route.')
  await next()
})
router.use('*', rateLimit)
router.onError(answerError)

/** The routes, whose types the website's RPC client sees (AppType). */
export const account = router
  // What would go, and what stands in the way, for the page to say before it asks.
  .get('/deletion', async (c) => {
    const { user, account } = await requireOwner(c)
    const sql = c.var.dbFresh()
    const [[counts], subscriptions, recent] = await Promise.all([
      sql<[Pick<DeletionPreview, 'keys' | 'connections' | 'classes' | 'assignments' | 'students'>]>`
        select
          (select count(*)::int from api_keys
            where account_id = ${account.id} and revoked_at is null and oauth_client_id is null) as keys,
          (select count(*)::int from api_keys
            where account_id = ${account.id} and revoked_at is null and oauth_client_id is not null) as connections,
          (select count(*)::int from lab_classes where account_id = ${account.id}) as classes,
          (select count(*)::int from lab_assignments a join lab_classes k on k.id = a.class_id
            where k.account_id = ${account.id}) as assignments,
          (select count(*)::int from lab_sittings s join lab_assignments a on a.id = s.assignment_id
            join lab_classes k on k.id = a.class_id where k.account_id = ${account.id}) as students`,
      // As the webhook last saw them, which is enough to show. Deleting asks Stripe itself.
      sql<{ status: string; plan_name: string | null; current_period_end: Date | null; cancel_at_period_end: boolean; ends_at: Date | null }[]>`
        select s.status, p.name as plan_name, s.current_period_end, s.cancel_at_period_end, s.ends_at
        from billing_subscriptions s left join plans p on p.id = s.plan_id
        where s.account_id = ${account.id}
        order by s.updated_at desc, s.id`,
      signedInRecently(c, sql, user.id),
    ])
    const first = (standing: 'running' | 'ending'): DeletionPlan | null => {
      const s = subscriptions.find((s) => standingOf(s) === standing)
      return s ? { status: s.status, plan_name: s.plan_name, until: (s.ends_at ?? s.current_period_end)?.toISOString() ?? null } : null
    }
    const data: DeletionPreview = {
      email: user.email, ...counts, blocked_by: first('running'), ending: first('ending'), signed_in_recently: recent,
    }
    return c.json({ data })
  })

  // Deletes the signed-in person's account, for good. Every session of theirs goes with it, so
  // they are signed out everywhere.
  .post('/deletion', body(DeletionSchema), async (c) => {
    const { user, account } = await requireOwner(c)
    const { confirm } = c.req.valid('json')
    const sql = c.var.dbFresh()
    if (!await signedInRecently(c, sql, user.id)) {
      throw new ApiError(403, 'sign_in_again', 'Sign in again to delete your account. Nothing was deleted.')
    }
    if (confirm.trim().toLowerCase() !== user.email.toLowerCase()) {
      throw new ApiError(400, 'confirmation_mismatch', 'That isn\'t the email address on this account. Nothing was deleted.')
    }
    await deletePerson(sql, billingStripe(c.env), { user: user.id, account: account.id })
    return c.json({ data: { deleted: true } })
  })
