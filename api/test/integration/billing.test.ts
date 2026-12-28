// Billing, end to end with Stripe stood in for (test/billing.ts): the pricing page's offers,
// checkout and the portal for someone signed in, and the webhook that sets an account's plan
// from its subscriptions, whatever order Stripe's events come in.
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { forgetOffers } from '../../src/billing/index.ts'
import type { BillingStatus, Offers } from '../../src/billing/schemas.ts'
import { WEBHOOK_PATH } from '../../src/billing/webhook.ts'
import { CLIENT_KEY, TEST_KEY } from '../fixture-keys.ts'
import { eventIds, fakeStripe, priceOf, PRICES, signedEvent, stripeId } from '../billing.ts'
import { api, apiWithBindings, closeDatabase, database, describeWithDatabase, withKey } from '../helpers.ts'
import { asSignedIn, deleteTestUsers, signIn, type TestSession } from '../sessions.ts'

vi.mock('../../src/billing/stripe.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/billing/stripe.ts')>()
  const { fakeStripe } = await import('../billing.ts')
  return {
    ...original,
    billingStripe: (env: { STRIPE_SECRET_KEY?: string }) => (env.STRIPE_SECRET_KEY ? fakeStripe : null),
  }
})

const post = (body?: unknown): RequestInit => body === undefined
  ? { method: 'POST' }
  : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }

const as = (who: TestSession, path: string, init: RequestInit = {}) => api(`/billing${path}`, asSignedIn(who, init))

/** Stripe sending an event to the webhook. */
async function deliver(type: string, object: Record<string, unknown>, options: Parameters<typeof signedEvent>[2] = {}) {
  const event = await signedEvent(type, object, options)
  const { status, body } = await api(WEBHOOK_PATH, {
    method: 'POST', headers: { 'stripe-signature': event.signature, 'content-type': 'application/json' }, body: event.body,
  })
  return { status, body, id: event.id }
}

/** Someone signed in, with their account made. */
async function customer(name: string): Promise<{ session: TestSession; account: string }> {
  const session = await signIn(name)
  await as(session, '')
  const [{ id }] = await database()<[{ id: string }]>`select id from accounts where personal_user_id = ${session.userId}`
  return { session, account: id }
}

const planOf = async (account: string) =>
  (await database()<[{ plan_id: string }]>`select plan_id from accounts where id = ${account}`)[0].plan_id

const customerOf = async (account: string) =>
  (await database()<[{ customer_id: string }?]>`select customer_id from billing_customers where account_id = ${account}`)[0]
    ?.customer_id

/** Checkout, then Stripe's subscription as Checkout would make it. */
async function subscribes(who: { session: TestSession; account: string }, plan = 'starter') {
  const { status } = await as(who.session, '/checkout', post({ plan }))
  expect(status).toBe(201)
  const cus = (await customerOf(who.account))!
  return fakeStripe.subscribe(cus, `${plan}_monthly`)
}

describeWithDatabase('billing', () => {
  beforeEach(() => {
    forgetOffers()
    fakeStripe.prices_ = [...PRICES]
  })
  afterAll(async () => {
    // Their customers and subscriptions go with their accounts (on delete cascade); the events
    // the webhook handled name no account, so they go by id.
    await deleteTestUsers()
    if (eventIds.length) await database()`delete from stripe_events where id in ${database()(eventIds)}`
    await closeDatabase()
  })

  it('offers the plans the database sells, at Stripe\'s prices, to the website alone', async () => {
    const { status, body } = await api('/billing/offers', withKey(CLIENT_KEY))
    expect(status).toBe(200)
    const offers: Offers = body.data
    expect(offers).toEqual({
      available: true,
      livemode: false,
      offers: [
        { plan: 'starter', plan_name: 'Starter', interval: 'month', lookup_key: 'starter_monthly', unit_amount: 1900, currency: 'usd' },
        { plan: 'starter', plan_name: 'Starter', interval: 'year', lookup_key: 'starter_yearly', unit_amount: 19000, currency: 'usd' },
        { plan: 'pro', plan_name: 'Pro', interval: 'month', lookup_key: 'pro_monthly', unit_amount: 4900, currency: 'usd' },
        { plan: 'pro', plan_name: 'Pro', interval: 'year', lookup_key: 'pro_yearly', unit_amount: 49000, currency: 'usd' },
      ],
    })
    expect((await api('/billing/offers')).status).toBe(403)
  })

  it('offers nothing it has no Stripe price for, and nothing without a key', async () => {
    fakeStripe.prices_ = PRICES.filter((p) => p.lookup_key !== 'pro_monthly')
      // A price whose interval isn't the one the database sells it by.
      .map((p) => (p.lookup_key === 'starter_yearly' ? { ...p, interval: 'month' } : p))
    const { body } = await api('/billing/offers', withKey(CLIENT_KEY))
    expect(body.data.offers.map((o: { lookup_key: string }) => o.lookup_key)).toEqual(['starter_monthly', 'pro_yearly'])
    const off = await apiWithBindings('/billing/offers', withKey(CLIENT_KEY),
      { STRIPE_SECRET_KEY: undefined } as unknown as Partial<Cloudflare.Env>)
    expect([off.response.status, off.body.data]).toEqual([200, { available: false, livemode: false, offers: [] }])
  })

  it('makes a checkout for someone signed in, with one customer per account', async () => {
    const who = await customer('Checkout Person')
    const before = fakeStripe.checkouts.length
    const first = await as(who.session, '/checkout', post({ plan: 'starter' }))
    expect(first.status).toBe(201)
    expect(first.body.data.url).toMatch(/^https:\/\/checkout\.stripe\.test\//)
    const second = await as(who.session, '/checkout', post({ plan: 'pro', interval: 'year' }))
    expect(second.status).toBe(201)
    const [a, b] = fakeStripe.checkouts.slice(before)
    expect(a).toMatchObject({
      account: who.account,
      price: priceOf('starter_monthly').id,
      success_url: 'https://arcosmos.test/account?billing=success',
      cancel_url: 'https://arcosmos.test/pricing?billing=canceled',
      automatic_tax: false,
    })
    expect(b.price).toBe(priceOf('pro_yearly').id)
    expect(a.customer).toBe(b.customer)
    expect(await customerOf(who.account)).toBe(a.customer)
    // Checkout alone changes no plan: the webhook does, once Stripe says it's paid for.
    expect(await planOf(who.account)).toBe('free')
  })

  it('refuses what isn\'t sold, someone signed out, and another key', async () => {
    const who = await customer('Wrong Plan Person')
    for (const body of [{ plan: 'team' }, { plan: 'team', interval: 'year' }, { plan: 'pilot' }]) {
      const { status, body: answer } = await as(who.session, '/checkout', post(body))
      expect([status, answer.error.code], JSON.stringify(body)).toEqual([404, 'not_offered'])
    }
    expect((await as(who.session, '/checkout', post({ plan: 'starter', extra: 1 }))).status).toBe(400)
    expect((await as(who.session, '/checkout', post({ plan: 'starter', interval: 'week' }))).status).toBe(400)
    const signedOut = await api('/billing/checkout', withKey(CLIENT_KEY, post({ plan: 'starter' })))
    expect([signedOut.status, signedOut.body.error.code]).toEqual([401, 'sign_in_required'])
    const otherKey = await api('/billing/checkout', withKey(TEST_KEY, post({ plan: 'starter' })))
    expect(otherKey.status).toBe(403)
    expect(await customerOf(who.account)).toBeUndefined()
  })

  it('sets the plan when Stripe says the subscription is active, and shows it', async () => {
    const who = await customer('Starter Person')
    const subscription = await subscribes(who)
    const { status, body } = await deliver('customer.subscription.created', { object: 'subscription', id: subscription.id, customer: subscription.customer })
    expect([status, body]).toEqual([200, { received: true }])
    expect(await planOf(who.account)).toBe('starter')
    const status_: BillingStatus = (await as(who.session, '')).body.data
    expect(status_).toMatchObject({
      available: true, livemode: false, plan: { id: 'starter', name: 'Starter' }, customer: true, may_manage: true,
    })
    expect(status_.subscriptions).toEqual([{
      id: subscription.id, status: 'active', plan: 'starter', plan_name: 'Starter', grants: true,
      current_period_end: new Date(1_800_000_000 * 1000).toISOString(), cancel_at_period_end: false, ends_at: null,
    }])
    // The account's keys get the plan's quota at once.
    const [{ monthly_requests }] = await database()<[{ monthly_requests: string }]>`
      select p.monthly_requests from accounts a join plans p on p.id = a.plan_id where a.id = ${who.account}`
    expect(Number(monthly_requests)).toBe(250_000)
  })

  it('refuses a second checkout while a plan is active', async () => {
    const who = await customer('Twice Person')
    await subscribes(who)
    const again = await as(who.session, '/checkout', post({ plan: 'pro' }))
    expect([again.status, again.body.error.code]).toEqual([409, 'already_subscribed'])
  })

  it('follows Stripe, not the event, when events come out of order', async () => {
    const who = await customer('Out Of Order Person')
    const subscription = await subscribes(who)
    const created = { object: 'subscription', id: subscription.id, customer: subscription.customer, status: 'active' }
    // Canceled in the portal; its event comes first, then the older one saying it's active.
    subscription.status = 'canceled'
    subscription.ended_at = 1_790_000_000
    await deliver('customer.subscription.deleted', { ...created, status: 'canceled' })
    expect(await planOf(who.account)).toBe('free')
    await deliver('customer.subscription.created', created)
    expect(await planOf(who.account)).toBe('free')
  })

  it('changes plan when the portal changes the price, and keeps it while a payment is retried', async () => {
    const who = await customer('Upgrade Person')
    const subscription = await subscribes(who)
    const event = { object: 'subscription', id: subscription.id, customer: subscription.customer }
    await deliver('customer.subscription.created', event)
    subscription.lookup_key = 'pro_monthly'
    await deliver('customer.subscription.updated', event)
    expect(await planOf(who.account)).toBe('pro')
    // Billed yearly instead: the same plan.
    subscription.lookup_key = 'pro_yearly'
    await deliver('customer.subscription.updated', event)
    expect(await planOf(who.account)).toBe('pro')
    subscription.status = 'past_due'
    await deliver('invoice.payment_failed', { object: 'invoice', id: stripeId('in'), customer: subscription.customer })
    expect(await planOf(who.account)).toBe('pro')
    subscription.status = 'unpaid'
    await deliver('customer.subscription.updated', event)
    expect(await planOf(who.account)).toBe('free')
  })

  it('does nothing more for an event it has already handled', async () => {
    const who = await customer('Repeat Person')
    const subscription = await subscribes(who)
    const event = await signedEvent('customer.subscription.created', { object: 'subscription', id: subscription.id, customer: subscription.customer })
    const send = () => api(WEBHOOK_PATH, { method: 'POST', headers: { 'stripe-signature': event.signature }, body: event.body })
    expect((await send()).body).toEqual({ received: true })
    const reads = fakeStripe.reads.get(subscription.customer)
    expect((await send()).body).toEqual({ received: true, duplicate: true })
    expect(fakeStripe.reads.get(subscription.customer)).toBe(reads)
  })

  it('links a customer made in Stripe\'s dashboard by the account it names, as a university\'s', async () => {
    const who = await customer('University Person')
    const cus = fakeStripe.dashboardCustomer({ arcosmos_account: who.account })
    const subscription = fakeStripe.subscribe(cus, 'pro_monthly')
    await deliver('customer.subscription.created', { object: 'subscription', id: subscription.id, customer: cus })
    expect(await customerOf(who.account)).toBe(cus)
    expect(await planOf(who.account)).toBe('pro')
    // A customer naming no account, or one already paid for by another, is left alone.
    const stray = fakeStripe.dashboardCustomer({ arcosmos_account: who.account })
    fakeStripe.subscribe(stray, 'starter_monthly')
    expect((await deliver('customer.created', { object: 'customer', id: stray })).status).toBe(200)
    expect(await customerOf(who.account)).toBe(cus)
    expect((await deliver('customer.created', { object: 'customer', id: fakeStripe.dashboardCustomer() })).status).toBe(200)
  })

  it('leaves a plan given by hand to an account that never bought one', async () => {
    const who = await customer('Pilot Person')
    await database()`update accounts set plan_id = 'pilot' where id = ${who.account}`
    const cus = fakeStripe.dashboardCustomer({ arcosmos_account: who.account })
    // A price this database doesn't sell grants nothing, and decides nothing.
    const subscription = fakeStripe.subscribe(cus, 'donation_monthly')
    await deliver('customer.subscription.created', { object: 'subscription', id: subscription.id, customer: cus })
    expect(await planOf(who.account)).toBe('pilot')
  })

  it('opens the billing portal for an account that has bought a plan', async () => {
    const who = await customer('Portal Person')
    const none = await as(who.session, '/portal', post())
    expect([none.status, none.body.error.code]).toEqual([409, 'no_billing'])
    await subscribes(who)
    const { status, body } = await as(who.session, '/portal', post())
    expect(status).toBe(201)
    expect(body.data.url).toMatch(/^https:\/\/billing\.stripe\.test\//)
    expect(fakeStripe.portals.at(-1)).toEqual({ customer: await customerOf(who.account), return_url: 'https://arcosmos.test/account' })
  })

  it('ignores a live event while billing is sandbox-only', async () => {
    const who = await customer('Live Person')
    const subscription = await subscribes(who)
    const { body } = await deliver('customer.subscription.created',
      { object: 'subscription', id: subscription.id, customer: subscription.customer }, { livemode: true })
    expect(body).toEqual({ received: true, ignored: 'livemode' })
    expect(await planOf(who.account)).toBe('free')
  })
})
