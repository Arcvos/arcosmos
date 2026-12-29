// /billing: buying an API plan through Stripe, for Arcosmos's website alone.
//
// The website sends a signed-in person to Stripe's Checkout to subscribe, and to Stripe's
// billing portal to change plan, cancel, or update a card. Neither changes a plan here: the
// webhook does, once Stripe says the subscription is paid for (webhook.ts, sync.ts).
//
// Sandbox-only until ESA authorises commercial use of Gaia's data (Linear ARC-2, ARC-5): a
// live key is refused (stripe.ts), and the pricing page marks the buttons as test mode.
import { Hono } from 'hono'
import type { Context } from 'hono'
import { body } from '../classroom/validate.ts'
import { answerError } from '../v1/errors.ts'
import { requestDatabases } from '../v1/databases.ts'
import { ApiError } from '../v1/envelope.ts'
import { authenticate } from '../v1/keys.ts'
import { rateLimit } from '../v1/rate-limit.ts'
import type { V1Env } from '../v1/router.ts'
import { requireViewer } from '../v1/session.ts'
import { CheckoutSchema, type BillingStatus, type BillingSubscription, type Interval, type Offer, type Offers, type StripePage } from './schemas.ts'
import { billingStripe, type BillingStripe } from './stripe.ts'
import { grants } from './sync.ts'

/** Where the root app mounts it. */
export const BILLING_BASE = '/billing'

/** How long an isolate keeps the prices it read from Stripe. The pricing page asks often. */
const OFFERS_TTL_MS = 10 * 60 * 1000

let offersCache: { key: string; at: number; offers: Offer[] } | undefined

/** Forgets the prices read from Stripe, for tests that change them. */
export function forgetOffers() {
  offersCache = undefined
}

const unavailable = () => new ApiError(503, 'billing_unavailable', 'Plans can\'t be bought here yet.')

const accountDeleted = () => new ApiError(401, 'sign_in_required', 'This account has been deleted.')

function stripeOf(c: Context<V1Env>): BillingStripe {
  const stripe = billingStripe(c.env)
  if (!stripe) throw unavailable()
  return stripe
}

/** The site's own address, where Stripe sends people back. */
function siteUrl(c: Context<V1Env>, path: string): string {
  if (!c.env.AUTH_URL) throw unavailable()
  return new URL(path, c.env.AUTH_URL).href
}

/** The plans on offer, each with its price from Stripe. A price Stripe lacks isn't offered. */
async function readOffers(c: Context<V1Env>, stripe: BillingStripe): Promise<Offer[]> {
  const key = c.env.STRIPE_SECRET_KEY ?? ''
  if (offersCache && offersCache.key === key && Date.now() - offersCache.at < OFFERS_TTL_MS) return offersCache.offers
  const sold = await c.var.dbFresh()<{ lookup_key: string; plan_id: string; plan_name: string; interval: Interval }[]>`
    select pp.lookup_key, pp.plan_id, p.name as plan_name, pp.interval
    from plan_prices pp join plans p on p.id = pp.plan_id
    where pp.offered
    order by p.monthly_requests, pp.interval`
  const prices = new Map((await stripe.prices(sold.map((s) => s.lookup_key))).map((p) => [p.lookup_key, p]))
  const offers = sold.flatMap((s): Offer[] => {
    const price = prices.get(s.lookup_key)
    if (!price || price.unit_amount == null || price.interval !== s.interval) {
      console.warn(`Stripe has no active ${s.interval}ly price with lookup key ${s.lookup_key}.`)
      return []
    }
    return [{
      plan: s.plan_id, plan_name: s.plan_name, interval: s.interval, lookup_key: s.lookup_key,
      unit_amount: price.unit_amount, currency: price.currency,
    }]
  })
  offersCache = { key, at: Date.now(), offers }
  return offers
}

/** Only an account's owner may buy or change its plan. */
async function requireOwner(c: Context<V1Env>) {
  const viewer = await requireViewer(c)
  if (viewer.account.role !== 'owner') {
    throw new ApiError(403, 'forbidden', 'Only the account\'s owner may change its plan.')
  }
  return viewer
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
export const billing = router
  // The pricing page's: what can be bought, at what price. Needs no one signed in. Billing
  // that isn't configured is an answer, not an error, so the page is still kept by its cache.
  .get('/offers', async (c) => {
    const stripe = billingStripe(c.env)
    const data: Offers = stripe
      ? { available: true, livemode: stripe.livemode, offers: await readOffers(c, stripe) }
      : { available: false, livemode: false, offers: [] }
    if (data.offers.length === 0) data.available = false
    return c.json({ data })
  })

  // The account page's: the account's plan, and its subscriptions as the webhook last saw them.
  .get('/', async (c) => {
    const { account } = await requireViewer(c)
    const stripe = billingStripe(c.env)
    const sql = c.var.dbFresh()
    const [[plan], [customer], subscriptions] = await Promise.all([
      sql<[{ id: string; name: string }]>`
        select p.id, p.name from accounts a join plans p on p.id = a.plan_id where a.id = ${account.id}`,
      sql<[{ found: boolean }?]>`select true as found from billing_customers where account_id = ${account.id}`,
      sql<(Omit<BillingSubscription, 'grants' | 'current_period_end' | 'ends_at'> & {
        current_period_end: Date | null
        ends_at: Date | null
      })[]>`
        select s.id, s.status, s.plan_id as plan, p.name as plan_name, s.current_period_end,
               s.cancel_at_period_end, s.ends_at
        from billing_subscriptions s left join plans p on p.id = s.plan_id
        where s.account_id = ${account.id}
        order by s.updated_at desc, s.id
        limit 20`,
    ])
    const data: BillingStatus = {
      available: Boolean(stripe),
      livemode: stripe?.livemode ?? false,
      plan,
      customer: Boolean(customer),
      may_manage: account.role === 'owner',
      subscriptions: subscriptions.map((s) => ({
        ...s,
        grants: grants(s.status),
        current_period_end: s.current_period_end?.toISOString() ?? null,
        ends_at: s.ends_at?.toISOString() ?? null,
      })),
    }
    return c.json({ data })
  })

  // A Checkout Session for a plan, made for the signed-in owner. The plan changes once the
  // webhook hears it's paid for, not when the person comes back.
  .post('/checkout', body(CheckoutSchema), async (c) => {
    const { user, account } = await requireOwner(c)
    const { plan, interval } = c.req.valid('json')
    const stripe = stripeOf(c)
    const sql = c.var.dbFresh()
    const [sold] = await sql<[{ lookup_key: string }?]>`
      select lookup_key from plan_prices where plan_id = ${plan} and "interval" = ${interval} and offered`
    if (!sold) throw new ApiError(404, 'not_offered', `The ${plan} plan can't be bought by the ${interval}.`)
    const [price] = await stripe.prices([sold.lookup_key])
    if (!price) {
      console.error(`Stripe has no active price with lookup key ${sold.lookup_key}.`)
      throw unavailable()
    }
    // One customer per account, made the first time it's needed. The account's row is locked,
    // so two requests at once make one, and Stripe's idempotency key makes a retry the same.
    const customer = await sql.begin(async (tx) => {
      const [held] = await tx`select 1 from accounts where id = ${account.id} for update`
      if (!held) throw accountDeleted()
      const [known] = await tx<[{ customer_id: string }?]>`
        select customer_id from billing_customers where account_id = ${account.id}`
      if (known) return known.customer_id
      const made = await stripe.createCustomer({ id: account.id, name: user.name || account.name, email: user.email })
      await tx`
        insert into billing_customers (account_id, customer_id, livemode)
        values (${account.id}, ${made.id}, ${made.livemode})`
      return made.id
    })
    // Locked again, so the account can't be deleted between here and the checkout's being made:
    // deleting it closes the checkouts there are (../account/deletion.ts), and one made after
    // could still be paid.
    const url = await sql.begin(async (tx) => {
      const [held] = await tx`select 1 from accounts where id = ${account.id} for update`
      if (!held) throw accountDeleted()
      // Asked of Stripe, not of the webhook's copy, which may not have heard of a checkout just
      // finished: a second subscription would bill twice.
      const subscriptions = await stripe.subscriptionsOf(customer)
      if (subscriptions.some((s) => grants(s.status))) {
        throw new ApiError(409, 'already_subscribed', 'This account already has a plan. Change it from the billing portal.')
      }
      return stripe.checkout({
        customer,
        price: price.id,
        account: account.id,
        success_url: siteUrl(c, '/account?billing=success'),
        cancel_url: siteUrl(c, '/pricing?billing=canceled'),
        automatic_tax: c.env.STRIPE_AUTOMATIC_TAX === 'true',
      })
    })
    const data: StripePage = { url }
    return c.json({ data }, 201)
  })

  // A billing portal session: change plan, cancel, update a card, read invoices.
  .post('/portal', async (c) => {
    const { account } = await requireOwner(c)
    const stripe = stripeOf(c)
    const [known] = await c.var.dbFresh()<[{ customer_id: string }?]>`
      select customer_id from billing_customers where account_id = ${account.id}`
    if (!known) throw new ApiError(409, 'no_billing', 'This account has never bought a plan.')
    const data: StripePage = { url: await stripe.portal(known.customer_id, siteUrl(c, '/account')) }
    return c.json({ data }, 201)
  })
