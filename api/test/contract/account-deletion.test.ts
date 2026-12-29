// Who may ask to delete an account: the website, for someone signed in. None of this reads the
// database.
import { describe, expect, it } from 'vitest'
import { standingOf } from '../../src/account/deletion.ts'
import { CLIENT_KEY } from '../fixture-keys.ts'
import { api, apiWithoutKey, withKey } from '../helpers.ts'

const calls: RequestInit[] = [
  {},
  { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'me@example.com' }) },
]

describe('/account/deletion', () => {
  it('needs a key, and only the website\'s', async () => {
    for (const init of calls) {
      const none = await apiWithoutKey('/account/deletion', init)
      expect([none.status, none.body.error.code]).toEqual([401, 'api_key_required'])
      const customer = await api('/account/deletion', init)
      expect([customer.status, customer.body.error.code]).toEqual([403, 'forbidden'])
      // An app's access token is a JWT, which only /mcp takes.
      const token = await apiWithoutKey('/account/deletion',
        { ...init, headers: { ...init.headers, authorization: 'Bearer eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ4In0.c2ln' } })
      expect([token.status, token.body.error.code]).toEqual([401, 'invalid_api_key'])
    }
  })

  it('ignores a session sent with a customer\'s key, and asks the website for one', async () => {
    for (const init of calls) {
      const customer = await api('/account/deletion', { ...init, headers: { ...init.headers, 'x-arcosmos-session': 'abc.def' } })
      expect(customer.status).toBe(403)
      const site = await api('/account/deletion', withKey(CLIENT_KEY, init))
      expect([site.status, site.body.error.code]).toEqual([401, 'sign_in_required'])
    }
  })

  it('is no part of the public API', async () => {
    const { body } = await api('/api/v1/openapi.json')
    expect(Object.keys(body.paths).filter((p) => p.includes('delet'))).toEqual([])
    expect((await api('/api/v1/account/deletion', { method: 'POST' })).status).toBe(404)
  })
})

describe('standingOf', () => {
  const end = new Date('2027-02-01T00:00:00Z')
  const s = (status: string, over = {}) => ({ status, current_period_end: end, cancel_at_period_end: false, ends_at: null, ...over })

  it('lets go of what has ended, or ends with a period already paid for', () => {
    expect(standingOf(s('canceled', { ends_at: end }))).toBe('over')
    expect(standingOf(s('incomplete_expired'))).toBe('over')
    expect(standingOf(s('active', { cancel_at_period_end: true }))).toBe('ending')
    expect(standingOf(s('active', { ends_at: end }))).toBe('ending')
    expect(standingOf(s('trialing', { cancel_at_period_end: true }))).toBe('ending')
  })

  it('holds on to what may charge again', () => {
    for (const status of ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete', 'a_new_status']) {
      expect(standingOf(s(status)), status).toBe('running')
    }
    // A payment is owed, though nothing follows it.
    expect(standingOf(s('past_due', { cancel_at_period_end: true }))).toBe('running')
    // Set to end, but only after it renews again.
    expect(standingOf(s('active', { ends_at: new Date('2027-06-01T00:00:00Z') }))).toBe('running')
  })
})
