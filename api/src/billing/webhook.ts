// POST /webhooks/stripe: what Stripe tells the API about payments and subscriptions.
//
// It takes no API key: Stripe signs each request with the endpoint's secret, and a request
// that isn't signed so is a 400. Every event that names a customer brings that customer's
// subscriptions up to date (sync.ts), so the handler needn't know each event type: a missed
// or repeated event changes nothing that the next one doesn't put right. Events are recorded
// once handled (stripe_events), and a failure answers 500, which Stripe retries for 3 days.
import type Stripe from 'stripe'
import type { DatabaseBindings, Sql } from '../db.ts'
import { requestDatabases } from '../v1/databases.ts'
import { billingStripe, LIVE_MODE_ALLOWED, verifiedEvent, type BillingBindings, type BillingStripe } from './stripe.ts'
import { syncCustomer } from './sync.ts'

/** Where the root app mounts it, outside /api/v1 and /billing, whose routes need a key. */
export const WEBHOOK_PATH = '/webhooks/stripe'

/**
 * Events about money that may need a person: a dispute, a refund, a card reported stolen.
 * They change no plan by themselves, so they're logged for now (ARC-5 asks for an alert).
 */
const NEEDS_A_PERSON = new Set(['charge.dispute.created', 'charge.refunded', 'radar.early_fraud_warning.created'])

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const failure = (status: number, code: string, message: string) => answer(status, { error: { code, message } })

/** The customer an event is about: its object's `customer`, or the object itself. */
export function customerOf(event: Stripe.Event): string | null {
  const object = event.data.object as { object?: string; id?: string; customer?: unknown }
  if (object.object === 'customer') return event.type === 'customer.deleted' ? null : object.id ?? null
  const customer = object.customer
  if (typeof customer === 'string') return customer
  if (customer && typeof customer === 'object' && 'id' in customer && typeof customer.id === 'string') return customer.id
  return null
}

/** What handling one event does. Exported for the tests. */
export async function handleEvent(sql: Sql, stripe: BillingStripe, event: Stripe.Event): Promise<void> {
  const customer = customerOf(event)
  if (NEEDS_A_PERSON.has(event.type)) console.warn(`Stripe ${event.type} (${event.id}), customer ${customer ?? 'none'}.`)
  if (customer) await syncCustomer(sql, stripe, customer)
}

/** Far more than an event Stripe sends. Anyone may post here, so no more than this is read. */
export const MAX_EVENT_BYTES = 1_000_000

/** The body as text, or null, unread past the limit, when it is larger than that. */
async function limitedText(request: Request): Promise<string | null> {
  if (!request.body) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request.body as ReadableStream<Uint8Array>) {
    size += chunk.byteLength
    if (size > MAX_EVENT_BYTES) return null
    chunks.push(chunk)
  }
  return new Blob(chunks).text()
}

export async function stripeWebhook(
  request: Request, env: BillingBindings & DatabaseBindings, ctx: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  const secret = env.STRIPE_WEBHOOK_SECRET
  const stripe = billingStripe(env)
  if (!secret || !stripe) return failure(503, 'unavailable', 'Billing is not configured.')
  const signature = request.headers.get('stripe-signature')
  if (!signature) return failure(400, 'invalid_signature', 'The request has no Stripe-Signature header.')
  // The signature is over the body exactly as sent, so it's read as text, never parsed first.
  const payload = await limitedText(request)
  if (payload === null) return failure(413, 'too_large', 'The body is larger than any Stripe event.')
  let event: Stripe.Event
  try {
    event = await verifiedEvent(payload, signature, secret)
  } catch {
    return failure(400, 'invalid_signature', 'The Stripe-Signature header does not match the body.')
  }
  if (event.livemode && !LIVE_MODE_ALLOWED) {
    // Answered 200, or Stripe would retry it for days.
    console.error(`Ignored live Stripe event ${event.id}: billing is sandbox-only until ARC-2.`)
    return answer(200, { received: true, ignored: 'livemode' })
  }
  const databases = requestDatabases(env)
  try {
    const sql = databases.dbFresh()
    const [seen] = await sql`select 1 from stripe_events where id = ${event.id}`
    if (seen) return answer(200, { received: true, duplicate: true })
    await handleEvent(sql, stripe, event)
    await sql`insert into stripe_events (id, type) values (${event.id}, ${event.type}) on conflict do nothing`
    return answer(200, { received: true })
  } catch (err) {
    console.error(`Stripe webhook failed on ${event.type} (${event.id}):`, err)
    return failure(500, 'internal_error', 'The event could not be handled. Stripe will send it again.')
  } finally {
    if (databases.opened()) ctx.waitUntil(databases.close())
  }
}
