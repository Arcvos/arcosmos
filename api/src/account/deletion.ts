// Deleting a person: their account with everything it owns, and their sign-in.
//
// It is one transaction, so a failure anywhere deletes nothing. What goes, and how
// (db/migrations; test/integration/account-deletion.test.ts puts a row in each and looks):
//
// - api_keys, by hand: its reference to accounts doesn't cascade. Connected apps are keys
//   too. api_usage_daily goes with them.
// - accounts, by hand. With it go account_members, account_usage,
//   account_found_arcosmos, billing_customers,
//   billing_subscriptions, and an instructor's row, classes, assignments, and their students'
//   sittings, names and answers.
// - auth_verification, by hand: a code an app hasn't exchanged yet names the person.
// - auth_user, by hand. With it go auth_session (the site's and the labs'), auth_account, and
//   apps' tokens and consents.
//
// A table that later holds something about a person must cascade from accounts or auth_user, or
// be deleted here.
//
// What stays: an app's registration (auth_oauth_client), which the app supplied and other
// people may use, and stripe_events, which names no one. Outside PostgreSQL, the requests
// dataset keeps the account's id for three months, and Stripe keeps its customer.
//
// What races it:
// - A request already past its key check records its usage afterwards. api_usage_daily and
//   account_usage reference what is gone, so the write fails and is logged (v1/usage.ts).
// - An app refreshing or exchanging a code, a live session making its account again
//   (personalAccount), and a student's answer all insert rows that reference deleted ones:
//   they wait for this to commit, then fail.
// - A checkout, or the webhook. Both lock the account's row, as this does before it asks
//   Stripe what is running, so no one can be charged for an account that is gone
//   (formal/models/account-deletion.tla.ts).
import type { TransactionSql } from 'postgres'
import type { BillingStripe } from '../billing/stripe.ts'
import { subscriptionRow, type SubscriptionRow } from '../billing/sync.ts'
import type { Sql } from '../db.ts'
import { ApiError } from '../v1/envelope.ts'

/** Where a person writes when they can't do it themselves. */
const PRIVACY_EMAIL = 'privacy@arcosmos.space'

type Standing = Pick<SubscriptionRow, 'status' | 'current_period_end' | 'cancel_at_period_end' | 'ends_at'>

/**
 * How a subscription bears on deleting its account:
 * - `over`: it has ended.
 * - `ending`: paid for, and set to end with the period. Until then the person could resume it
 *   in a billing portal left open, so deleting the account ends it at once.
 * - `running`: it renews, or a payment is owed or on its way.
 */
export function standingOf(s: Standing): 'over' | 'ending' | 'running' {
  if (s.status === 'canceled' || s.status === 'incomplete_expired') return 'over'
  if (s.status !== 'active' && s.status !== 'trialing') return 'running'
  // A date to cancel at, further off than this period, would still renew until then.
  const endsWithPeriod = s.ends_at !== null && s.current_period_end !== null && s.ends_at <= s.current_period_end
  return s.cancel_at_period_end || endsWithPeriod ? 'ending' : 'running'
}

/**
 * Refuses while the account's Stripe customer has a subscription that may charge again. Asked
 * of Stripe, not of the webhook's copy, with the account's row locked. Checkouts left open are
 * closed first: one paid afterwards would start a subscription nobody could reach.
 *
 * Gives what ends the subscriptions set to end, for the caller to run last.
 */
async function refuseWhileCharged(tx: TransactionSql, stripe: BillingStripe | null, account: string): Promise<() => Promise<void>> {
  const [customer] = await tx<[{ customer_id: string }?]>`
    select customer_id from billing_customers where account_id = ${account}`
  if (!customer) return async () => {}
  const unknown = () => new ApiError(503, 'billing_unavailable',
    `Stripe couldn't be asked whether a plan is still running, so nothing was deleted. Try again in a few minutes, or write to ${PRIVACY_EMAIL}.`)
  if (!stripe) throw unknown()
  let subscriptions: SubscriptionRow[]
  try {
    await stripe.closeCheckouts(customer.customer_id)
    subscriptions = (await stripe.subscriptionsOf(customer.customer_id)).map((s) => subscriptionRow(s, new Map()))
  } catch (err) {
    console.error('Stripe could not be asked before deleting an account:', err)
    throw unknown()
  }
  if (subscriptions.some((s) => standingOf(s) === 'running')) {
    throw new ApiError(409, 'subscription_running',
      'This account has a plan that Stripe is still charging for. Cancel it in billing first. Nothing was deleted.')
  }
  const ending = subscriptions.filter((s) => standingOf(s) === 'ending')
  return async () => {
    try {
      for (const { id } of ending) await stripe.cancelNow(id)
    } catch (err) {
      console.error('Stripe could not end a plan while deleting an account:', err)
      throw new ApiError(503, 'billing_unavailable',
        `Stripe couldn't end your plan, so nothing was deleted. Try again in a few minutes, or write to ${PRIVACY_EMAIL}.`)
    }
  }
}

const isDeadlock = (err: unknown) => (err as { code?: string } | null)?.code === '40P01'

/** Deletes the person and their personal account. Throws, having deleted nothing, where it can't. */
export async function deletePerson(sql: Sql, stripe: BillingStripe | null, person: { user: string; account: string }): Promise<void> {
  // A request recording a key's first use of the day holds the key and wants the account, the
  // other way round from here. PostgreSQL then ends one of the two; if it's this one, again.
  for (let attempt = 1; ; attempt++) {
    try {
      return await sql.begin((tx) => deleteRows(tx, stripe, person))
    } catch (err) {
      if (!isDeadlock(err) || attempt === 3) throw err
    }
  }
}

async function deleteRows(tx: TransactionSql, stripe: BillingStripe | null, { user, account }: { user: string; account: string }) {
  // Only the person's own account, whatever is asked. Another request may have deleted it.
  const [held] = await tx`select 1 from accounts where id = ${account} and personal_user_id = ${user} for update`
  if (!held) throw new ApiError(401, 'sign_in_required', 'This account has already been deleted.')
  const endPlans = await refuseWhileCharged(tx, stripe, account)
  await tx`delete from api_keys where account_id = ${account}`
  await tx`delete from accounts where id = ${account}`
  // An app registered while someone was signed in would carry their id, and go with them,
  // taking other people's connections. None does today: they register themselves.
  await tx`update auth_oauth_client set user_id = null where user_id = ${user}`
  await tx`delete from auth_verification where position(${user} in value) > 0`
  await tx`delete from auth_user where id = ${user}`
  // Last, since it can't be undone: only the commit can still fail, leaving the account kept
  // and its plan ended. If Stripe refuses, this throws and everything above is undone.
  await endPlans()
}
