// What /billing's requests and answers look like. Like the classroom's, these routes are the
// website's alone: in no OpenAPI document or SDK. The website reads their types over RPC.
import { z } from '@hono/zod-openapi'

export const IntervalSchema = z.enum(['month', 'year'])
export type Interval = z.infer<typeof IntervalSchema>

export const CheckoutSchema = z.object({
  plan: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, 'That is not a plan.'),
  interval: IntervalSchema.default('month'),
}).strict()

/** A plan as it can be bought: its price, read from Stripe by the price's lookup key. */
export interface Offer {
  plan: string
  plan_name: string
  interval: Interval
  lookup_key: string
  /** In the currency's smallest unit: cents. */
  unit_amount: number
  currency: string
}

export interface Offers {
  /** Whether plans can be bought here: billing is configured and Stripe answered. */
  available: boolean
  /**
   * Whether payments are real. False in the sandbox, where only Stripe's test cards work:
   * the site says so beside each button.
   */
  livemode: boolean
  offers: Offer[]
}

export interface BillingSubscription {
  id: string
  /** Stripe's: active, trialing, past_due, incomplete, incomplete_expired, unpaid, canceled, paused. */
  status: string
  /** The plan it grants, or null for a price this database doesn't sell. */
  plan: string | null
  plan_name: string | null
  /** Whether its status grants the plan now. */
  grants: boolean
  current_period_end: string | null
  cancel_at_period_end: boolean
  /** When it ends or ended, where it is set to. */
  ends_at: string | null
}

export interface BillingStatus {
  /** Whether billing is configured: checkout and the portal can be opened. */
  available: boolean
  livemode: boolean
  plan: { id: string; name: string }
  /** Whether the account has a Stripe customer, so the billing portal has something to show. */
  customer: boolean
  /** Only the account's owner may buy or change its plan. */
  may_manage: boolean
  subscriptions: BillingSubscription[]
}

/** Where Stripe's own pages are: a checkout or the billing portal. */
export interface StripePage {
  url: string
}
