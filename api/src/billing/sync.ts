// Keeps an account's subscriptions, and the plan they grant, as Stripe holds them.
//
// The webhook (webhook.ts) calls syncCustomer for every event that names a customer. It
// never trusts the event's own copy of a subscription: Stripe delivers events in no order,
// and retries them, so an older event can arrive after a newer one. Instead it locks the
// account's row and reads the customer's subscriptions from Stripe inside the lock. Whatever
// order the events come in, the last sync to finish wrote what Stripe held after the last
// change (formal/models/billing-webhooks.tla.ts checks this).
import type Stripe from 'stripe'
import type { TransactionSql } from 'postgres'
import type { Sql } from '../db.ts'
import type { BillingStripe } from './stripe.ts'

/**
 * The statuses under which a subscription grants its plan. Past due still grants: Stripe is
 * retrying the payment (Smart Retries), and the subscription ends if every retry fails.
 */
export const GRANTING = ['active', 'trialing', 'past_due'] as const

/** Whether a subscription in this status grants its plan. */
export const grants = (status: string) => (GRANTING as readonly string[]).includes(status)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The account a Stripe customer pays for. One made at checkout is in billing_customers. One
 * made in Stripe's dashboard, as a university's is, names its account in its metadata
 * (`arcosmos_account`), and is linked here the first time an event names it. An account keeps
 * the first customer linked to it: another naming it is logged and left unlinked.
 */
export async function accountOfCustomer(sql: Sql, stripe: BillingStripe, customerId: string): Promise<string | null> {
  const find = async () => {
    const [row] = await sql<[{ account_id: string }?]>`
      select account_id from billing_customers where customer_id = ${customerId}`
    return row?.account_id ?? null
  }
  const known = await find()
  if (known) return known
  const customer = await stripe.customer(customerId)
  const named = customer?.metadata?.arcosmos_account
  if (!customer || !named || !UUID.test(named)) return null
  const [linked] = await sql<[{ account_id: string }?]>`
    insert into billing_customers (account_id, customer_id, livemode)
    select id, ${customerId}, ${customer.livemode} from accounts where id = ${named}
    on conflict do nothing
    returning account_id`
  if (linked) return linked.account_id
  // Linked by a request at the same time, or the account has another customer, or none such.
  const again = await find()
  if (!again) console.warn(`Stripe customer ${customerId} names account ${named}, which has another customer or doesn't exist.`)
  return again
}

/** A subscription's row, as billing_subscriptions keeps it. */
export interface SubscriptionRow {
  id: string
  status: string
  lookup_key: string | null
  plan_id: string | null
  current_period_end: Date | null
  cancel_at_period_end: boolean
  ends_at: Date | null
  livemode: boolean
}

const date = (seconds: number | null | undefined) => (seconds == null ? null : new Date(seconds * 1000))

/**
 * A subscription as a row. Its plan is its price's, by lookup key (plan_prices): the item whose
 * price grants a plan, else its first. A price this database doesn't sell grants none.
 */
export function subscriptionRow(subscription: Stripe.Subscription, planOf: ReadonlyMap<string, string>): SubscriptionRow {
  const items = subscription.items.data
  const item = items.find((i) => i.price.lookup_key && planOf.has(i.price.lookup_key)) ?? items[0]
  const lookupKey = item?.price.lookup_key ?? null
  return {
    id: subscription.id,
    status: subscription.status,
    lookup_key: lookupKey,
    plan_id: lookupKey ? planOf.get(lookupKey) ?? null : null,
    // Since API version 2025-03-31, the period is each item's.
    current_period_end: date(item?.current_period_end),
    cancel_at_period_end: subscription.cancel_at_period_end,
    ends_at: date(subscription.ended_at ?? subscription.cancel_at),
    livemode: subscription.livemode,
  }
}

/**
 * The plan an account's subscriptions give it, which this sets on the account: the plan with
 * the most requests among those its granting subscriptions grant; else Free, once it has
 * bought any plan. An account that never bought one keeps the plan it was given by hand
 * (`pnpm ingest plan`), such as a pilot. Null where nothing changes.
 */
export async function settlePlan(tx: TransactionSql, account: string): Promise<string | null> {
  const [best] = await tx<[{ plan_id: string }?]>`
    select s.plan_id from billing_subscriptions s join plans p on p.id = s.plan_id
    where s.account_id = ${account} and s.status in ${tx([...GRANTING])}
    order by p.monthly_requests desc, s.id
    limit 1`
  let plan = best?.plan_id ?? null
  if (!plan) {
    const [bought] = await tx`
      select 1 from billing_subscriptions where account_id = ${account} and plan_id is not null limit 1`
    if (bought) plan = 'free'
  }
  if (plan) await tx`update accounts set plan_id = ${plan} where id = ${account} and plan_id is distinct from ${plan}`
  return plan
}

export interface SyncResult {
  account: string
  /** The plan the account's subscriptions give it, or null where they decide nothing. */
  plan: string | null
  subscriptions: SubscriptionRow[]
}

/**
 * Brings one customer's subscriptions, and its account's plan, up to what Stripe holds now.
 * Null for a customer that pays for no account, or whose account has just been deleted.
 */
export async function syncCustomer(sql: Sql, stripe: BillingStripe, customerId: string): Promise<SyncResult | null> {
  const account = await accountOfCustomer(sql, stripe, customerId)
  if (!account) return null
  return sql.begin(async (tx) => {
    // Locked first, read from Stripe after: a sync that started earlier but read earlier
    // can't then write over this one's newer state.
    const [held] = await tx`select 1 from accounts where id = ${account} for update`
    if (!held) return null
    const subscriptions = await stripe.subscriptionsOf(customerId)
    const prices = await tx<{ lookup_key: string; plan_id: string }[]>`select lookup_key, plan_id from plan_prices`
    const planOf = new Map(prices.map((p) => [p.lookup_key, p.plan_id]))
    const rows = subscriptions.map((s) => subscriptionRow(s, planOf))
    for (const row of rows) {
      await tx`
        insert into billing_subscriptions (
          id, account_id, status, lookup_key, plan_id, current_period_end, cancel_at_period_end, ends_at, livemode
        ) values (
          ${row.id}, ${account}, ${row.status}, ${row.lookup_key}, ${row.plan_id}, ${row.current_period_end},
          ${row.cancel_at_period_end}, ${row.ends_at}, ${row.livemode}
        )
        on conflict (id) do update set
          status = excluded.status, lookup_key = excluded.lookup_key, plan_id = excluded.plan_id,
          current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end,
          ends_at = excluded.ends_at, livemode = excluded.livemode, updated_at = now()`
    }
    return { account, plan: await settlePlan(tx, account), subscriptions: rows }
  })
}
