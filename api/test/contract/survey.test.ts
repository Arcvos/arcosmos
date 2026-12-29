// Who may call the survey's routes, and what an answer may hold. None of this reads the database.
import { describe, expect, it } from 'vitest'
import { DETAIL_MAX, FOUND_IN, FoundAnswerSchema } from '../../src/survey/schemas.ts'
import { CLIENT_KEY } from '../fixture-keys.ts'
import { api, apiWithoutKey, withKey } from '../helpers.ts'

const post = (body: unknown): RequestInit =>
  ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('/survey', () => {
  it('needs a key, and only the website\'s', async () => {
    const none = await apiWithoutKey('/survey/found')
    expect([none.status, none.body.error.code]).toEqual([401, 'api_key_required'])
    for (const init of [{}, post({ source: null })]) {
      const { status, body } = await api('/survey/found', init)
      expect([status, body.error.code]).toEqual([403, 'forbidden'])
    }
  })

  it('asks the website for a session', async () => {
    for (const init of [{}, post({ source: 'reddit' })]) {
      const { status, body } = await api('/survey/found', withKey(CLIENT_KEY, init))
      expect([status, body.error.code]).toEqual([401, 'sign_in_required'])
    }
  })

  it('refuses an answer it doesn\'t offer', async () => {
    for (const answer of [{}, { source: 'tv' }, { source: '' }, { source: 'reddit', extra: 1 }]) {
      const { status, body } = await api('/survey/found', withKey(CLIENT_KEY, post(answer)))
      expect([status, body.error.code], JSON.stringify(answer)).toEqual([400, 'invalid_request'])
    }
  })

  it('takes a detail with "other" alone, of a bounded length and printable', () => {
    const ok = (value: unknown) => FoundAnswerSchema.safeParse(value).success
    for (const source of [...FOUND_IN, null]) expect(ok({ source }), String(source)).toBe(true)
    expect(ok({ source: 'other', detail: 'A talk at ESO' })).toBe(true)
    expect(ok({ source: 'other', detail: '  ' })).toBe(true)
    expect(ok({ source: 'reddit', detail: 'r/space' })).toBe(false)
    expect(ok({ source: null, detail: 'no' })).toBe(false)
    expect(ok({ source: 'other', detail: 'x'.repeat(DETAIL_MAX) })).toBe(true)
    expect(ok({ source: 'other', detail: 'x'.repeat(DETAIL_MAX + 1) })).toBe(false)
    expect(ok({ source: 'other', detail: 'a\u001b[2Jb' })).toBe(false)
  })

  it('is no part of the public API', async () => {
    const { body } = await api('/api/v1/openapi.json')
    expect(Object.keys(body.paths).filter((p) => p.includes('survey'))).toEqual([])
  })
})
