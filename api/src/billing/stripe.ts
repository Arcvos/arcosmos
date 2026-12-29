// The Stripe calls billing makes, behind one small interface, so the routes and the webhook
// never hold the SDK themselves and the tests can stand in for Stripe (test/billing.ts).
//
// Billing is sandbox-only until ESA authorises commercial use of Gaia's data (Linear ARC-2,
// ARC-5): a live key is refused here, so no real checkout can be made by mistake, whatever
// the Worker's secrets say. Allowing one is the change to LIVE_MODE_ALLOWED.
import Stripe from 'stripe'

/** Whether a live key may be used. False until ARC-2 is closed: billing runs in the sandbox only. */
export const LIVE_MODE_ALLOWED = false

export interface BillingBindings {
  /** A restricted key (`rk_test_…`) for the Stripe sandbox. Without it, billing is off. */
  STRIPE_SECRET_KEY?: string
  /** The signing secret of the webhook endpoint (`whsec_…`), from the dashboard or `stripe listen`. */
  STRIPE_WEBHOOK_SECRET?: string
  /**
   * `true` turns on Stripe Tax in checkout. Only once the account has a head office address
   * and a tax registration: without one Stripe collects no tax while seeming to.
   */
  STRIPE_AUTOMATIC_TAX?: string
}

/** A Stripe Price, as billing needs it. */
export interface StripePrice {
  id: string
  lookup_key: string
  unit_amount: number | null
  currency: string
  interval: string | null
  livemode: boolean
}

export interface CheckoutRequest {
  customer: string
  price: string
  account: string
  success_url: string
  cancel_url: string
  automatic_tax: boolean
}

export interface BillingStripe {
  /** Whether the key is a live one, which LIVE_MODE_ALLOWED refuses until ARC-2. */
  livemode: boolean
  /** The active prices with these lookup keys. */
  prices(lookupKeys: string[]): Promise<StripePrice[]>
  /** A customer for an account, made once: the idempotency key makes a repeat return the first. */
  createCustomer(account: { id: string; name: string; email: string }): Promise<{ id: string; livemode: boolean }>
  /** A customer, or null where Stripe has none (or it was deleted). */
  customer(id: string): Promise<Stripe.Customer | null>
  /** Every subscription of a customer, ended ones included, as Stripe holds them now. */
  subscriptionsOf(customer: string): Promise<Stripe.Subscription[]>
  /** A Checkout Session's address, for a subscription to one price. */
  checkout(request: CheckoutRequest): Promise<string>
  /** Closes the customer's Checkout Sessions still open, so none can be paid any more. */
  closeCheckouts(customer: string): Promise<void>
  /**
   * Ends a subscription now, for good: nothing more is charged, and nothing is credited or
   * refunded for the time left. One already ended is left as it is.
   */
  cancelNow(subscription: string): Promise<void>
  /** A Customer Portal session's address. */
  portal(customer: string, returnUrl: string): Promise<string>
}

/** The tag checkout sessions carry in the dashboard, to tell this flow's from any other. */
export const INTEGRATION_IDENTIFIER = 'arcosmos_api_plans_qkzrwmtd'

const isLiveKey = (key: string) => /^(sk|rk)_live_/.test(key)

function sdk(key: string): Stripe {
  return new Stripe(key, {
    // Workers have fetch, not Node's http.
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 2,
    timeout: 10_000,
    appInfo: { name: 'Arcosmos', url: 'https://arcosmos.space' },
  })
}

/** Stripe as billing uses it, or null where billing is off: no key, or a live one while refused. */
export function billingStripe(env: BillingBindings): BillingStripe | null {
  const key = env.STRIPE_SECRET_KEY
  if (!key) return null
  if (isLiveKey(key) && !LIVE_MODE_ALLOWED) {
    console.error('Billing refused a live Stripe key: billing is sandbox-only until ESA authorises commercial use (ARC-2).')
    return null
  }
  const stripe = sdk(key)
  return {
    livemode: isLiveKey(key),

    async prices(lookupKeys) {
      if (lookupKeys.length === 0) return []
      const list = await stripe.prices.list({ lookup_keys: lookupKeys, active: true, limit: 100 })
      return list.data.flatMap((price) => price.lookup_key
        ? [{
            id: price.id,
            lookup_key: price.lookup_key,
            unit_amount: price.unit_amount,
            currency: price.currency,
            interval: price.recurring?.interval ?? null,
            livemode: price.livemode,
          }]
        : [])
    },

    async createCustomer(account) {
      const customer = await stripe.customers.create(
        { name: account.name, email: account.email, metadata: { arcosmos_account: account.id } },
        { idempotencyKey: `customer-${account.id}` },
      )
      return { id: customer.id, livemode: customer.livemode }
    },

    async customer(id) {
      try {
        const customer = await stripe.customers.retrieve(id)
        return customer.deleted ? null : customer
      } catch (err) {
        if (err instanceof Stripe.errors.StripeInvalidRequestError && err.statusCode === 404) return null
        throw err
      }
    },

    async subscriptionsOf(customer) {
      const found: Stripe.Subscription[] = []
      for await (const subscription of stripe.subscriptions.list({ customer, status: 'all', limit: 100 })) {
        found.push(subscription)
      }
      return found
    },

    async checkout(request) {
      const tax = request.automatic_tax
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: request.customer,
        client_reference_id: request.account,
        line_items: [{ price: request.price, quantity: 1 }],
        success_url: request.success_url,
        cancel_url: request.cancel_url,
        metadata: { arcosmos_account: request.account },
        subscription_data: { metadata: { arcosmos_account: request.account } },
        integration_identifier: INTEGRATION_IDENTIFIER,
        ...(tax && {
          automatic_tax: { enabled: true },
          tax_id_collection: { enabled: true },
          customer_update: { address: 'auto', name: 'auto' },
        }),
      })
      if (!session.url) throw new Error(`Checkout session ${session.id} has no address.`)
      return session.url
    },

    async closeCheckouts(customer) {
      for await (const { id } of stripe.checkout.sessions.list({ customer, status: 'open', limit: 100 })) {
        try {
          await stripe.checkout.sessions.expire(id)
        } catch (err) {
          // Paid or expired since it was listed: closed either way. Otherwise it failed.
          if ((await stripe.checkout.sessions.retrieve(id)).status === 'open') throw err
        }
      }
    },

    async cancelNow(id) {
      try {
        // Both false are Stripe's defaults, said here because money depends on them: no credit
        // for the time left, and no final invoice (docs.stripe.com/api/subscriptions/cancel).
        await stripe.subscriptions.cancel(id, { prorate: false, invoice_now: false })
      } catch (err) {
        // Stripe refuses to cancel one that has ended, perhaps by a try whose answer was lost.
        if ((await stripe.subscriptions.retrieve(id)).status !== 'canceled') throw err
      }
    },

    async portal(customer, returnUrl) {
      const session = await stripe.billingPortal.sessions.create({ customer, return_url: returnUrl })
      return session.url
    },
  }
}

/**
 * The event a webhook request carries, once its signature is checked against the endpoint's
 * secret. Throws where the signature is missing, wrong or more than five minutes old.
 */
export function verifiedEvent(payload: string, signature: string, secret: string): Promise<Stripe.Event> {
  return Stripe.webhooks.constructEventAsync(payload, signature, secret, undefined, Stripe.createSubtleCryptoProvider())
}
