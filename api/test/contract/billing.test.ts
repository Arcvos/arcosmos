// Who may call billing's routes, and that the webhook refuses what Stripe didn't sign. None of
// this reads the database.
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { MAX_EVENT_BYTES, WEBHOOK_PATH } from '../../src/billing/webhook.ts'
import { signedEvent } from '../billing.ts'
import { CLIENT_KEY } from '../fixture-keys.ts'
import { api, apiWithBindings, apiWithoutKey, withKey } from '../helpers.ts'

const post = (body: unknown): RequestInit =>
  ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('/billing', () => {
  it('needs a key, and only the website\'s', async () => {
    const none = await apiWithoutKey('/billing/offers')
    expect([none.status, none.body.error.code]).toEqual([401, 'api_key_required'])
    for (const path of ['/billing', '/billing/offers']) {
      const { status, body } = await api(path)
      expect([status, body.error.code]).toEqual([403, 'forbidden'])
    }
  })

  it('asks the website for a session to buy or manage a plan', async () => {
    for (const [path, init] of [['/billing', {}], ['/billing/checkout', post({ plan: 'starter' })], ['/billing/portal', post({})]] as const) {
      const { status, body } = await api(path, withKey(CLIENT_KEY, init))
      expect([status, body.error.code], path).toEqual([401, 'sign_in_required'])
    }
  })

  it('is no part of the public API', async () => {
    const { body } = await api('/api/v1/openapi.json')
    expect(Object.keys(body.paths).filter((p) => p.includes('billing'))).toEqual([])
  })
})

describe(WEBHOOK_PATH, () => {
  const send = (body: string, headers: Record<string, string>, bindings = {}) =>
    apiWithBindings(WEBHOOK_PATH, { method: 'POST', headers, body }, bindings)

  it('refuses a request Stripe didn\'t sign', async () => {
    const event = await signedEvent('customer.subscription.created', { object: 'subscription', id: 'sub_x', customer: 'cus_x' })
    const unsigned = await send(event.body, {})
    expect([unsigned.response.status, unsigned.body.error.code]).toEqual([400, 'invalid_signature'])
    const forged = await signedEvent('customer.subscription.created', { object: 'subscription' }, { secret: 'whsec_someone_else' })
    const wrong = await send(event.body, { 'stripe-signature': forged.signature })
    expect([wrong.response.status, wrong.body.error.code]).toEqual([400, 'invalid_signature'])
    // The body changed after signing.
    const changed = await send(event.body.replace('cus_x', 'cus_y'), { 'stripe-signature': event.signature })
    expect(changed.response.status).toBe(400)
  })

  it('reads no more than an event could hold', async () => {
    const { response, body } = await send('x'.repeat(MAX_EVENT_BYTES + 1), { 'stripe-signature': 't=1,v1=00' })
    expect([response.status, body.error.code]).toEqual([413, 'too_large'])
  })

  it('says billing is off where it isn\'t configured', async () => {
    const event = await signedEvent('customer.created', { object: 'customer', id: 'cus_x' })
    const { response, body } = await send(event.body, { 'stripe-signature': event.signature },
      { STRIPE_WEBHOOK_SECRET: undefined } as unknown as Partial<Cloudflare.Env>)
    expect([response.status, body.error.code]).toEqual([503, 'unavailable'])
  })

  it('refuses a live key while billing is sandbox-only', async () => {
    const event = await signedEvent('customer.created', { object: 'customer', id: 'cus_x' })
    const { response } = await send(event.body, { 'stripe-signature': event.signature },
      { STRIPE_SECRET_KEY: 'rk_live_not_allowed' } as unknown as Partial<Cloudflare.Env>)
    expect(response.status).toBe(503)
  })

  it('answers only POST', async () => {
    const { status } = await exports.default.fetch(new Request(`https://api.test${WEBHOOK_PATH}`))
    expect(status).toBe(404)
  })
})
