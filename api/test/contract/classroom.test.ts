// Who may call the classroom's routes, and that they stay out of the public API. None of
// this reads the database.
import { describe, expect, it } from 'vitest'
import { asSignedIn } from '../sessions.ts'
import { CLIENT_KEY } from '../fixture-keys.ts'
import { api, apiWithoutKey, withKey } from '../helpers.ts'

const ID = '0b5e6c1e-4f7a-4d2b-9a43-6f1e2d8c9b10'
const json = (method: string, body: unknown): RequestInit =>
  ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('/classroom', () => {
  it('needs a key', async () => {
    const { status, body } = await apiWithoutKey('/classroom')
    expect([status, body.error.code]).toEqual([401, 'api_key_required'])
  })

  it('refuses a customer\'s key, on the students\' routes too', async () => {
    for (const path of ['/classroom', '/classroom/links/k7qm-r2xd']) {
      const { status, body } = await api(path)
      expect([status, body.error.code]).toEqual([403, 'forbidden'])
    }
  })

  it('asks the website for a session on every route of a professor\'s', async () => {
    const calls: [string, RequestInit][] = [
      ['/classroom', {}],
      ['/classroom/instructor', {}],
      ['/classroom/classes', json('POST', { name: 'Stars' })],
      [`/classroom/classes/${ID}`, json('PATCH', { name: 'Stars' })],
      [`/classroom/classes/${ID}`, { method: 'DELETE' }],
      [`/classroom/classes/${ID}/assignments`, json('POST', { lab: 'hr', activity: 'census' })],
      [`/classroom/assignments/${ID}`, {}],
      [`/classroom/assignments/${ID}`, json('PATCH', { closed: true })],
      [`/classroom/assignments/${ID}`, { method: 'DELETE' }],
      [`/classroom/assignments/${ID}/students`, {}],
      [`/classroom/assignments/${ID}/students/${ID}`, {}],
      [`/classroom/assignments/${ID}/students/${ID}`, { method: 'DELETE' }],
    ]
    for (const [path, init] of calls) {
      const { status, body } = await api(path, withKey(CLIENT_KEY, init))
      expect([path, init.method, status, body.error.code]).toEqual([path, init.method, 401, 'sign_in_required'])
    }
  })

  it('checks a body before anything else', async () => {
    const bad: [string, RequestInit][] = [
      ['/classroom/classes', json('POST', { name: '  ' })],
      ['/classroom/classes', json('POST', { name: 'Stars', extra: 1 })],
      ['/classroom/classes', json('POST', { name: 'Stars', names: 'yes' })],
      ['/classroom/links/k7qm-r2xd/sittings', json('POST', { name: { first: 'Maya' } })],
      ['/classroom/links/k7qm-r2xd/sittings', json('POST', { name: { first: 'Maya', last: 'Tor\nres' } })],
      [`/classroom/classes/${ID}/assignments`, json('POST', { lab: 'hr', activity: 'census', due_on: '2027-02-30' })],
      [`/classroom/classes/${ID}/assignments`, json('POST', { lab: '../hr', activity: 'census' })],
      [`/classroom/classes/${ID}/assignments`, json('POST', { lab: 'hr', activity: 'census', finish_later: 'yes' })],
      [`/classroom/sittings/${ID}/answers/axes`, json('PUT', { answer: 'Upper left' })],
    ]
    for (const [path, init] of bad) {
      const { status, body } = await api(path, asSignedIn({ cookie: 'not-checked' }, init))
      expect([path, status, body.error.code]).toEqual([path, 400, 'invalid_request'])
    }
  })

  it('is in no public document', async () => {
    const { body } = await api('/api/v1/openapi.json')
    expect(Object.keys(body.paths).filter((path) => path.includes('classroom'))).toEqual([])
  })
})
