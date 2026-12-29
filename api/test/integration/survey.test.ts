// How someone found Arcosmos: asked once, at an account's first key, and never in its way.
import { afterAll, expect, it } from 'vitest'
import { api, closeDatabase, database, describeWithDatabase } from '../helpers.ts'
import { asSignedIn, deleteTestUsers, signIn, type TestSession } from '../sessions.ts'

const post = (body: unknown): RequestInit =>
  ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

const asks = async (who: TestSession) => {
  const { status, body } = await api('/survey/found', asSignedIn(who))
  expect(status).toBe(200)
  return body.data.ask as boolean
}
const answer = (who: TestSession, body: unknown) => api('/survey/found', asSignedIn(who, post(body)))

async function makeKey(who: TestSession): Promise<string> {
  const { status, body } = await api('/api/v1/api-keys', asSignedIn(who, post({})))
  expect(status).toBe(201)
  return body.data.id
}

const stored = (who: TestSession) => database()<{ source: string | null; detail: string | null }[]>`
  select f.source, f.detail from account_found_arcosmos f join accounts a on a.id = f.account_id
  where a.personal_user_id = ${who.userId}`

describeWithDatabase('how someone found Arcosmos', () => {
  afterAll(async () => {
    await deleteTestUsers()
    await closeDatabase()
  })

  it('is asked after the first key, and not before it or after the second', async () => {
    const who = await signIn()
    expect(await asks(who)).toBe(false)
    await makeKey(who)
    expect(await asks(who)).toBe(true)
    await makeKey(who)
    expect(await asks(who)).toBe(false)
  })

  it('isn\'t asked again because the first key was revoked', async () => {
    const who = await signIn()
    const id = await makeKey(who)
    await api(`/api/v1/api-keys/${id}`, asSignedIn(who, { method: 'DELETE' }))
    await makeKey(who)
    expect(await asks(who)).toBe(false)
  })

  it('doesn\'t take a connected app for a first key', async () => {
    const who = await signIn()
    await asks(who) // makes the account
    await database()`
      insert into api_keys (account_id, prefix, secret_sha256, oauth_client_id)
      select id, 'arc_test00', ${crypto.randomUUID()}, 'test-app' from accounts where personal_user_id = ${who.userId}`
    expect(await asks(who)).toBe(false)
    await makeKey(who)
    expect(await asks(who)).toBe(true)
  })

  it('keeps the first answer, and doesn\'t ask again', async () => {
    const who = await signIn()
    await makeKey(who)
    const { status, body } = await answer(who, { source: 'other', detail: '  A talk at ESO ' })
    expect([status, body.data]).toEqual([201, { ask: false }])
    expect(await asks(who)).toBe(false)
    expect((await answer(who, { source: 'reddit' })).status).toBe(201)
    expect(await stored(who)).toEqual([{ source: 'other', detail: 'A talk at ESO' }])
  })

  it('takes a skip for good', async () => {
    const who = await signIn()
    await makeKey(who)
    expect((await answer(who, { source: null })).status).toBe(201)
    expect(await asks(who)).toBe(false)
    expect(await stored(who)).toEqual([{ source: null, detail: null }])
  })
})
