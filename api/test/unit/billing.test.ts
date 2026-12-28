// How billing reads Stripe's objects: a subscription's plan, the customer an event is about.
import type Stripe from 'stripe'
import { describe, expect, it } from 'vitest'
import { grants, subscriptionRow } from '../../src/billing/sync.ts'
import { customerOf } from '../../src/billing/webhook.ts'
import { asStripe } from '../billing.ts'

const PLANS = new Map([['starter_monthly', 'starter'], ['pro_monthly', 'pro']])

describe('subscriptionRow', () => {
  it('takes the plan from the price\'s lookup key, and the period from its item', () => {
    const row = subscriptionRow(asStripe({ id: 'sub_a', customer: 'cus_a', status: 'active', lookup_key: 'pro_monthly' }), PLANS)
    expect(row).toEqual({
      id: 'sub_a', status: 'active', lookup_key: 'pro_monthly', plan_id: 'pro',
      current_period_end: new Date(1_800_000_000_000), cancel_at_period_end: false, ends_at: null, livemode: false,
    })
  })

  it('grants nothing for a price the database doesn\'t sell', () => {
    const row = subscriptionRow(asStripe({ id: 'sub_b', customer: 'cus_a', status: 'active', lookup_key: 'other' }), PLANS)
    expect([row.lookup_key, row.plan_id]).toEqual(['other', null])
  })

  it('gives when a subscription set to cancel ends', () => {
    const row = subscriptionRow(asStripe({
      id: 'sub_c', customer: 'cus_a', status: 'active', lookup_key: 'starter_monthly', cancel_at_period_end: true, cancel_at: 1_800_000_000,
    }), PLANS)
    expect([row.cancel_at_period_end, row.ends_at]).toEqual([true, new Date(1_800_000_000_000)])
  })
})

describe('grants', () => {
  it('lets a plan stand while it is paid for or a payment is retried', () => {
    expect(['active', 'trialing', 'past_due'].map(grants)).toEqual([true, true, true])
    expect(['incomplete', 'incomplete_expired', 'unpaid', 'canceled', 'paused'].map(grants)).toEqual([false, false, false, false, false])
  })
})

describe('customerOf', () => {
  const event = (type: string, object: Record<string, unknown>) => ({ type, data: { object } }) as unknown as Stripe.Event
  it('finds the customer an event is about', () => {
    expect(customerOf(event('invoice.paid', { object: 'invoice', customer: 'cus_a' }))).toBe('cus_a')
    expect(customerOf(event('checkout.session.completed', { object: 'checkout.session', customer: { id: 'cus_b' } }))).toBe('cus_b')
    expect(customerOf(event('customer.updated', { object: 'customer', id: 'cus_c' }))).toBe('cus_c')
    expect(customerOf(event('customer.deleted', { object: 'customer', id: 'cus_c' }))).toBeNull()
    expect(customerOf(event('price.updated', { object: 'price', id: 'price_a' }))).toBeNull()
  })
})
