// Stripe, as billing's tests see it: customers, prices and subscriptions in memory, and webhook
// events signed with the suite's secret, as Stripe signs them. A test file stands it in for
// the real one with vi.mock (integration/billing.test.ts).
import { env } from 'cloudflare:workers'
import Stripe from 'stripe'
import type { BillingStripe, CheckoutRequest, StripePrice } from '../src/billing/stripe.ts'

const letters = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')

/** The webhook secret vitest.config.ts binds. */
export const WEBHOOK_SECRET = (env as unknown as { STRIPE_WEBHOOK_SECRET: string }).STRIPE_WEBHOOK_SECRET

/** An id as Stripe writes them, with its prefix. */
export const stripeId = (prefix: string) => `${prefix}_test${letters(14)}`

export interface FakeSubscription {
  id: string
  customer: string
  status: string
  lookup_key: string
  current_period_end?: number
  cancel_at_period_end?: boolean
  ended_at?: number | null
  cancel_at?: number | null
}

/** As Stripe gives a subscription: the fields billing reads, and the rest left out. */
export function asStripe(s: FakeSubscription): Stripe.Subscription {
  return {
    id: s.id,
    object: 'subscription',
    customer: s.customer,
    status: s.status,
    cancel_at_period_end: s.cancel_at_period_end ?? false,
    cancel_at: s.cancel_at ?? null,
    ended_at: s.ended_at ?? null,
    livemode: false,
    items: {
      object: 'list',
      data: [{
        id: stripeId('si'),
        price: { id: stripeId('price'), lookup_key: s.lookup_key },
        current_period_end: s.current_period_end ?? 1_800_000_000,
      }],
    },
  } as unknown as Stripe.Subscription
}

export const PRICES: StripePrice[] = [
  { id: stripeId('price'), lookup_key: 'starter_monthly', unit_amount: 1900, currency: 'usd', interval: 'month', livemode: false },
  { id: stripeId('price'), lookup_key: 'starter_yearly', unit_amount: 19000, currency: 'usd', interval: 'year', livemode: false },
  { id: stripeId('price'), lookup_key: 'pro_monthly', unit_amount: 4900, currency: 'usd', interval: 'month', livemode: false },
  { id: stripeId('price'), lookup_key: 'pro_yearly', unit_amount: 49000, currency: 'usd', interval: 'year', livemode: false },
]

/** A price of the fake's, by lookup key. */
export const priceOf = (lookupKey: string) => PRICES.find((p) => p.lookup_key === lookupKey)!

export class FakeStripe implements BillingStripe {
  livemode = false
  prices_ = [...PRICES]
  customers = new Map<string, { id: string; metadata: Record<string, string> }>()
  subscriptions = new Map<string, FakeSubscription>()
  checkouts: CheckoutRequest[] = []
  /** The customer of each checkout still open to be paid. */
  openCheckouts: string[] = []
  /** Set to have every call about a customer's checkouts fail, as when Stripe is down. */
  down = false
  portals: { customer: string; return_url: string }[] = []
  /** How many times each customer's subscriptions were read. */
  reads = new Map<string, number>()
  /** Made by idempotency key, as Stripe does: the same key gives the same customer. */
  private byIdempotencyKey = new Map<string, string>()

  async prices(lookupKeys: string[]) {
    return this.prices_.filter((p) => lookupKeys.includes(p.lookup_key))
  }

  async createCustomer(account: { id: string }) {
    const key = `customer-${account.id}`
    let id = this.byIdempotencyKey.get(key)
    if (!id) {
      id = stripeId('cus')
      this.byIdempotencyKey.set(key, id)
      this.customers.set(id, { id, metadata: { arcosmos_account: account.id } })
    }
    return { id, livemode: false }
  }

  async customer(id: string) {
    const found = this.customers.get(id)
    return found ? ({ ...found, object: 'customer', livemode: false } as unknown as Stripe.Customer) : null
  }

  async subscriptionsOf(customer: string) {
    this.reads.set(customer, (this.reads.get(customer) ?? 0) + 1)
    return [...this.subscriptions.values()].filter((s) => s.customer === customer).map(asStripe)
  }

  async checkout(request: CheckoutRequest) {
    this.checkouts.push(request)
    this.openCheckouts.push(request.customer)
    return `https://checkout.stripe.test/c/pay/${stripeId('cs')}`
  }

  async closeCheckouts(customer: string) {
    if (this.down) throw new Error('Stripe is down')
    this.openCheckouts = this.openCheckouts.filter((c) => c !== customer)
  }

  /** Set to have Stripe refuse to end a subscription. */
  refusesToCancel = false
  /** The subscriptions ended at once, in order. */
  canceled: string[] = []

  async cancelNow(id: string) {
    if (this.refusesToCancel) throw new Error('Stripe refused')
    this.canceled.push(id)
    Object.assign(this.subscriptions.get(id)!, { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) })
  }

  async portal(customer: string, returnUrl: string) {
    this.portals.push({ customer, return_url: returnUrl })
    return `https://billing.stripe.test/p/session/${stripeId('bps')}`
  }

  /** A customer made in Stripe's dashboard, as a university's is. */
  dashboardCustomer(metadata: Record<string, string> = {}) {
    const id = stripeId('cus')
    this.customers.set(id, { id, metadata })
    return id
  }

  subscribe(customer: string, lookupKey: string, status = 'active'): FakeSubscription {
    const subscription = { id: stripeId('sub'), customer, status, lookup_key: lookupKey }
    this.subscriptions.set(subscription.id, subscription)
    return subscription
  }
}

/** The one the mocked billingStripe gives, while a key is configured. */
export const fakeStripe = new FakeStripe()

/**
 * The id of every event signedEvent has made, so a file that delivers them can delete what the
 * webhook stored of them (`stripe_events`) once it's done, as integration/billing.test.ts does.
 */
export const eventIds: string[] = []

/** A webhook event as Stripe sends one: its body, and the Stripe-Signature header over it. */
export async function signedEvent(
  type: string, object: Record<string, unknown>,
  { id = stripeId('evt'), livemode = false, secret = WEBHOOK_SECRET } = {},
): Promise<{ id: string; body: string; signature: string }> {
  eventIds.push(id)
  const body = JSON.stringify({
    id, object: 'event', type, livemode, api_version: '2026-12-16.endive', created: Math.floor(Date.now() / 1000),
    data: { object },
  })
  const signature = await Stripe.webhooks.generateTestHeaderStringAsync({
    payload: body, secret, cryptoProvider: Stripe.createSubtleCryptoProvider(),
  })
  return { id, body, signature }
}
