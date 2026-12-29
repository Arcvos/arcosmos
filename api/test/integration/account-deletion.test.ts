// Deleting an account, end to end: a person with a row in every table that can hold something
// about them deletes their account, and nothing of theirs is left, while someone else's stays
// exactly as it was. Then what refuses it, and what races it.
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { deletePerson } from '../../src/account/deletion.ts'
import type { DeletionPreview } from '../../src/account/schemas.ts'
import { WEBHOOK_PATH } from '../../src/billing/webhook.ts'
import { saveUsage } from '../../src/v1/usage.ts'
import { eventIds, fakeStripe, signedEvent, stripeId } from '../billing.ts'
import { api, closeDatabase, database, describeWithDatabase } from '../helpers.ts'
import { asSignedIn, deleteTestUsers, signIn, type TestSession } from '../sessions.ts'

vi.mock('../../src/billing/stripe.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/billing/stripe.ts')>()
  const { fakeStripe } = await import('../billing.ts')
  return {
    ...original,
    billingStripe: (env: { STRIPE_SECRET_KEY?: string }) => (env.STRIPE_SECRET_KEY ? fakeStripe : null),
  }
})

interface Person {
  session: TestSession
  email: string
  account: string
  key: string
  secret: string
  connection: string
  customer: string
  sitting: string
  code: string
}

const post = (body: unknown): RequestInit =>
  ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

const preview = async (who: Pick<Person, 'session'>) => {
  const { status, body } = await api('/account/deletion', asSignedIn(who.session))
  expect(status).toBe(200)
  return body.data as DeletionPreview
}

const remove = (who: Pick<Person, 'session' | 'email'>, confirm = who.email) =>
  api('/account/deletion', asSignedIn(who.session, post({ confirm })))

/** An OAuth client the test registers. It isn't anyone's, so it stays when a person goes. */
const CLIENT_ID = `https://client.example/deletion/${crypto.randomUUID()}.json`
let clientMade = false

/** Someone signed in, and their account. */
async function person(name: string): Promise<{ session: TestSession; email: string; account: string }> {
  const session = await signIn(name)
  await preview({ session })
  const [{ id }] = await database()<[{ id: string }]>`select id from accounts where personal_user_id = ${session.userId}`
  return { session, email: `${session.userId}@arcosmos.test`, account: id }
}

/** Someone with a row in every table that can hold something about a person. */
async function settled(name: string): Promise<Person> {
  const sql = database()
  const who = await person(name)
  const { session, account } = who
  const user = session.userId
  const made = await api('/api/v1/api-keys', asSignedIn(session, post({ name: `${name}'s key` })))
  expect(made.status).toBe(201)
  const key: string = made.body.data.id
  await saveUsage(sql, {
    api_key_id: key, requested_at: new Date(), method: 'GET', route: '/catalogs', path: '/catalogs', status: 200,
    duration_ms: 1, client_app: null, via: null,
  }, { account_id: account, period: '2026-12-01', requests: 1 })

  if (!clientMade) {
    await sql`insert into auth_oauth_client (id, client_id, name, redirect_uris) values (${CLIENT_ID}, ${CLIENT_ID}, 'An app', '[]')`
    clientMade = true
  }
  const [{ id: connection }] = await sql<[{ id: string }]>`
    insert into api_keys (account_id, name, prefix, secret_sha256, oauth_client_id)
    values (${account}, 'An app', 'arc_app', ${crypto.randomUUID()}, ${CLIENT_ID}) returning id`
  const [{ id: sessionId }] = await sql<[{ id: string }]>`select id from auth_session where token = ${session.token}`
  // The labs' sign-in: another session of the same person.
  await sql`insert into auth_session (id, token, user_id, expires_at, ip_address, user_agent)
    values (${crypto.randomUUID()}, ${crypto.randomUUID()}, ${user}, now() + interval '1 day', '192.0.2.1', 'A browser')`
  await sql`insert into auth_account (id, user_id, provider_id, account_id, access_token)
    values (${crypto.randomUUID()}, ${user}, 'github', ${crypto.randomUUID()}, 'encrypted')`
  await sql`insert into auth_verification (id, identifier, value, expires_at)
    values (${crypto.randomUUID()}, ${crypto.randomUUID()}, ${JSON.stringify({ type: 'authorization_code', userId: user, sessionId })}, now() + interval '10 minutes')`
  const refresh = crypto.randomUUID()
  await sql`insert into auth_oauth_refresh_token (id, token, client_id, session_id, user_id, expires_at, created_at, scopes)
    values (${refresh}, ${refresh}, ${CLIENT_ID}, ${sessionId}, ${user}, now() + interval '30 days', now(), '[]')`
  await sql`insert into auth_oauth_access_token (id, token, client_id, user_id, refresh_id, expires_at, created_at, scopes)
    values (${crypto.randomUUID()}, ${crypto.randomUUID()}, ${CLIENT_ID}, ${user}, ${refresh}, now() + interval '1 hour', now(), '[]')`
  await sql`insert into auth_oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
    values (${crypto.randomUUID()}, ${CLIENT_ID}, ${user}, '["data:read"]', now(), now())`

  const customer = fakeStripe.dashboardCustomer({ arcosmos_account: account })
  await sql`insert into billing_customers (account_id, customer_id, livemode) values (${account}, ${customer}, false)`
  await sql`insert into billing_subscriptions (id, account_id, status, livemode) values (${stripeId('sub')}, ${account}, 'canceled', false)`

  await sql`insert into account_found_arcosmos (account_id, source) values (${account}, 'reddit')`
  await sql`insert into instructors (account_id, shown_name, school) values (${account}, ${`Dr. ${name}`}, 'A university')`
  const [{ id: classId }] = await sql<[{ id: string }]>`
    insert into lab_classes (account_id, name, names) values (${account}, 'Stars', true) returning id`
  const code = crypto.randomUUID().replaceAll('-', '').slice(0, 8)
  const [{ id: assignment }] = await sql<[{ id: string }]>`
    insert into lab_assignments (class_id, code, lab, activity) values (${classId}, ${code}, 'hr', 'census') returning id`
  const [{ id: sitting }] = await sql<[{ id: string }]>`
    insert into lab_sittings (assignment_id, first_name, last_name, student_id)
    values (${assignment}, 'Ada', 'Student', gen_random_uuid()) returning id`
  await sql`insert into lab_answers (sitting_id, step, first_answer, first_verdict, answer, verdict, tries)
    values (${sitting}, 'one', 'Left', 'incorrect', 'Right', 'correct', 2)`
  return { ...who, key, secret: made.body.data.secret, connection, customer, sitting, code }
}

/** Every table that isn't astronomy's. */
const ACCOUNT_TABLES = /^(auth_|account|api_|billing_|lab_|instructors$|stripe_|plan)/

/** How many rows of each table name the person anywhere: by an id, a name, an address. */
async function traces(who: Person): Promise<Record<string, number>> {
  const sql = database()
  const tables = (await sql<{ name: string }[]>`
    select relname as name from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace`)
    .map((t) => t.name).filter((name) => ACCOUNT_TABLES.test(name))
  const ids = [who.session.userId, who.account, who.key, who.connection, who.customer, who.sitting].map((id) => `%${id}%`)
  const found: Record<string, number> = {}
  for (const table of tables) {
    const [{ n }] = await sql<[{ n: number }]>`
      select count(*)::int as n from ${sql(table)} t where t::text like any(${ids})`
    if (n) found[table] = n
  }
  return found
}

const EVERYWHERE = {
  accounts: 1, account_members: 1, account_usage: 1, account_found_arcosmos: 1, api_keys: 2, api_usage_daily: 1,
  auth_user: 1, auth_session: 2, auth_account: 1, auth_verification: 1,
  auth_oauth_refresh_token: 1, auth_oauth_access_token: 1, auth_oauth_consent: 1,
  billing_customers: 1, billing_subscriptions: 1,
  instructors: 1, lab_classes: 1, lab_sittings: 1, lab_answers: 1,
}

describeWithDatabase('deleting an account', () => {
  beforeEach(() => {
    fakeStripe.down = false
    fakeStripe.refusesToCancel = false
  })
  afterAll(async () => {
    await deleteTestUsers()
    await database()`delete from auth_oauth_client where client_id = ${CLIENT_ID}`
    if (eventIds.length) await database()`delete from stripe_events where id in ${database()(eventIds)}`
    await closeDatabase()
  })

  it('says what would go', async () => {
    const who = await settled('Preview Person')
    expect(await preview(who)).toEqual({
      email: who.email, keys: 1, connections: 1, classes: 1, assignments: 1, students: 1,
      blocked_by: null, ending: null, signed_in_recently: true,
    })
  })

  it('leaves nothing of the person, and everything of anyone else', async () => {
    const [who, other] = [await settled('Leaving Person'), await settled('Staying Person')]
    const [before, others] = [await traces(who), await traces(other)]
    // lab_assignments holds only its class's id and its own.
    expect(before).toEqual(EVERYWHERE)
    expect(others).toEqual(EVERYWHERE)

    const { status, body } = await remove(who, ` ${who.email.toUpperCase()} `)
    expect([status, body.data]).toEqual([200, { deleted: true }])

    expect(await traces(who)).toEqual({})
    expect(await traces(other)).toEqual(others)
    const [assignments] = await database()<[{ n: number }]>`
      select count(*)::int as n from lab_assignments where code in ${database()([who.code, other.code])}`
    expect(assignments.n).toBe(1)
    // The app itself is no one's.
    expect(await database()`select 1 from auth_oauth_client where client_id = ${CLIENT_ID}`).toHaveLength(1)

    // Signed out, and the key refused, at once.
    const session = await api('/account/deletion', asSignedIn(who.session))
    expect([session.status, session.body.error.code]).toEqual([401, 'sign_in_required'])
    const key = await api('/api/v1/catalogs', { headers: { authorization: `Bearer ${who.secret}` } })
    expect([key.status, key.body.error.code]).toEqual([401, 'invalid_api_key'])
    expect((await remove(who)).status).toBe(401)
  })

  it('knows of every table that hangs on a person', async () => {
    // Every reference to a person's rows, followed down. One that neither cascades nor clears
    // would stop a deletion, unless deletion.ts deletes its rows by hand.
    const references = await database()<{ child: string; parent: string; action: string }[]>`
      with recursive held(t) as (
        select unnest(array['accounts'::regclass, 'auth_user'::regclass])::oid
        union
        select c.conrelid from pg_constraint c join held on c.confrelid = held.t where c.contype = 'f' and c.confdeltype <> 'n')
      select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent, c.confdeltype as action
      from pg_constraint c join held on c.confrelid = held.t where c.contype = 'f'`
    const stops = references.filter((r) => !['c', 'n'].includes(r.action)).map((r) => `${r.child} -> ${r.parent}`)
    expect(stops.sort()).toEqual(['accounts -> auth_user', 'api_keys -> accounts'])
  })

  it('keeps an app someone registered while signed in', async () => {
    const who = await person('Registering Person')
    const id = `registered-${crypto.randomUUID()}`
    await database()`insert into auth_oauth_client (id, client_id, user_id, redirect_uris) values (${id}, ${id}, ${who.session.userId}, '[]')`
    try {
      expect((await remove(who)).status).toBe(200)
      expect(await database()`select user_id from auth_oauth_client where id = ${id}`).toEqual([{ user_id: null }])
    } finally {
      await database()`delete from auth_oauth_client where id = ${id}`
    }
  })

  it('wants the account\'s own address, and a recent sign-in', async () => {
    const who = await settled('Careful Person')
    for (const confirm of ['', 'delete', 'someone@else.test']) {
      const { status, body } = await remove(who, confirm)
      expect([status, body.error.code]).toEqual([400, 'confirmation_mismatch'])
    }
    await database()`update auth_session set created_at = now() - interval '61 minutes', updated_at = now() where token = ${who.session.token}`
    expect((await preview(who)).signed_in_recently).toBe(false)
    const { status, body } = await remove(who)
    expect([status, body.error.code]).toEqual([403, 'sign_in_again'])
    expect(await traces(who)).toEqual(EVERYWHERE)
  })

  it('refuses while a plan may be charged for, whatever the webhook has heard', async () => {
    const who = await settled('Paying Person')
    const subscription = fakeStripe.subscribe(who.customer, 'starter_monthly')
    // The webhook hasn't heard of it, so the page doesn't know either.
    expect((await preview(who)).blocked_by).toBeNull()
    for (const status of ['active', 'past_due', 'incomplete']) {
      subscription.status = status
      const { status: answer, body } = await remove(who)
      expect([answer, body.error.code], status).toEqual([409, 'subscription_running'])
    }
    expect(await traces(who)).toEqual(EVERYWHERE)

    expect(fakeStripe.canceled).not.toContain(subscription.id)
  })

  it('ends at once a plan set to end, so no portal left open can resume it', async () => {
    const who = await settled('Ending Person')
    const over = fakeStripe.subscribe(who.customer, 'starter_monthly', 'canceled')
    const ending = Object.assign(fakeStripe.subscribe(who.customer, 'pro_monthly'), { cancel_at_period_end: true })

    // Refused by Stripe: everything is still there.
    fakeStripe.refusesToCancel = true
    const refused = await remove(who)
    expect([refused.status, refused.body.error.code]).toEqual([503, 'billing_unavailable'])
    expect(await traces(who)).toEqual(EVERYWHERE)
    expect(ending.status).toBe('active')

    fakeStripe.refusesToCancel = false
    expect((await remove(who)).status).toBe(200)
    expect(await traces(who)).toEqual({})
    expect(ending.status).toBe('canceled')
    expect(fakeStripe.canceled).toContain(ending.id)
    expect(fakeStripe.canceled).not.toContain(over.id)
  })

  it('answers a key or a checkout asked for as the account goes with a 401, and asks Stripe for nothing', async () => {
    const who = await person('Racing Person')
    const customers = fakeStripe.customers.size
    // Holds the account's row, as a deletion does, until both requests are waiting for it.
    let waiting: Promise<{ status: number; body: any }[]> | undefined
    await database().begin(async (tx) => {
      const [{ pid }] = await tx<[{ pid: number }]>`select pg_backend_pid() as pid from accounts where id = ${who.account} for update`
      waiting = Promise.all([
        api('/api/v1/api-keys', asSignedIn(who.session, post({ name: 'late' }))),
        api('/billing/checkout', asSignedIn(who.session, post({ plan: 'starter' }))),
      ])
      await vi.waitFor(async () => {
        // A transaction otherwise keeps the first answer pg_stat_activity gave it. The second
        // request may wait for the first, not for this.
        await tx`select pg_stat_clear_snapshot()`
        const [{ n }] = await tx<[{ n: number }]>`
          with first as (select pid from pg_stat_activity where ${pid}::int = any(pg_blocking_pids(pid)))
          select count(*)::int as n from pg_stat_activity
          where pg_blocking_pids(pid) && (select array_agg(pid) || ${pid}::int from first)`
        expect(n).toBeGreaterThanOrEqual(2)
      }, { timeout: 5000, interval: 50 })
      await tx`delete from accounts where id = ${who.account}`
      await tx`delete from auth_user where id = ${who.session.userId}`
    })
    for (const { status, body } of await waiting!) expect([status, body.error?.code]).toEqual([401, 'sign_in_required'])
    expect(fakeStripe.customers.size).toBe(customers)
  })

  it('says which plan is in the way, or would be given up', async () => {
    const who = await settled('Shown Person')
    const id = stripeId('sub')
    await database()`
      insert into billing_subscriptions (id, account_id, status, plan_id, current_period_end, livemode)
      values (${id}, ${who.account}, 'active', 'starter', '2027-01-15T00:00:00Z', false)`
    expect(await preview(who)).toMatchObject({
      blocked_by: { status: 'active', plan_name: 'Starter', until: '2027-01-15T00:00:00.000Z' }, ending: null,
    })
    await database()`update billing_subscriptions set cancel_at_period_end = true where id = ${id}`
    expect(await preview(who)).toMatchObject({ blocked_by: null, ending: { plan_name: 'Starter' } })
  })

  it('deletes nothing when Stripe can\'t be asked', async () => {
    const who = await settled('Unlucky Person')
    fakeStripe.down = true
    const { status, body } = await remove(who)
    expect([status, body.error.code]).toEqual([503, 'billing_unavailable'])
    expect(await traces(who)).toEqual(EVERYWHERE)
  })

  it('closes a checkout left open, and makes none after', async () => {
    const who = await person('Undecided Person')
    expect((await api('/billing/checkout', asSignedIn(who.session, post({ plan: 'starter' })))).status).toBe(201)
    const customer = fakeStripe.checkouts.at(-1)!.customer
    expect(fakeStripe.openCheckouts).toContain(customer)
    expect((await remove(who)).status).toBe(200)
    expect(fakeStripe.openCheckouts).not.toContain(customer)
    expect((await api('/billing/checkout', asSignedIn(who.session, post({ plan: 'starter' })))).status).toBe(401)
    expect(fakeStripe.openCheckouts).not.toContain(customer)
  })

  it('answers Stripe\'s later events, and links nothing', async () => {
    const who = await settled('Billed Person')
    expect((await remove(who)).status).toBe(200)
    const event = await signedEvent('customer.subscription.deleted', { object: 'subscription', id: stripeId('sub'), customer: who.customer })
    const { status } = await api(WEBHOOK_PATH, { method: 'POST', headers: { 'stripe-signature': event.signature }, body: event.body })
    expect(status).toBe(200)
    expect(await traces(who)).toEqual({})
  })

  it('leaves nothing behind when requests are still finishing', async () => {
    const who = await settled('Busy Person')
    const usage = (day: number) => saveUsage(database(), {
      api_key_id: who.key, requested_at: new Date(Date.UTC(2026, 10, day)), method: 'GET', route: '/catalogs', path: '/catalogs',
      status: 200, duration_ms: 1, client_app: null, via: null,
    }, { account_id: who.account, period: `2025-${String(day).padStart(2, '0')}-01`, requests: 1 })
    const answer = (step: string) => api(`/classroom/sittings/${who.sitting}/answers/${step}`, asSignedIn(who.session, {
      ...post({ first: { answer: 'A', verdict: 'recorded' }, answer: 'A', verdict: 'recorded', tries: 1, questions: 9 }), method: 'PUT',
    }))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const [gone] = await Promise.all([
      remove(who),
      ...Array.from({ length: 12 }, (_, i) => usage(i + 1)),
      ...['a', 'b', 'c', 'd'].map(answer),
      ...Array.from({ length: 4 }, () => api('/account/deletion', asSignedIn(who.session))),
      api('/api/v1/api-keys', asSignedIn(who.session, post({ name: 'late' }))),
    ])
    await usage(20)
    quiet.mockRestore()
    expect(gone.status).toBe(200)
    expect(await traces(who)).toEqual({})
  })

  it('takes only the person\'s own account', async () => {
    const [who, other] = [await person('One Person'), await settled('Another Person')]
    await expect(deletePerson(database(), fakeStripe, { user: who.session.userId, account: other.account })).rejects.toThrow()
    expect(await traces(other)).toEqual(EVERYWHERE)
  })
})
