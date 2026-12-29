// The prototype benchmark routes answer only to the internal token.
import { createExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import app from '../../src/index.ts'

const INTERNAL_TOKEN = 'an-internal-token'
// No coordinates, so the route itself refuses it with a 400.
const ask = async (token: string | null, bindings: object = { INTERNAL_TOKEN }) =>
  (await app.fetch(
    new Request('https://api.test/internal/gaia/cone', { headers: token === null ? {} : { 'x-internal-token': token } }),
    { ...env, ...bindings }, createExecutionContext(),
  )).status

it('takes the internal token and nothing else', async () => {
  expect(await ask(INTERNAL_TOKEN)).toBe(400)
  for (const wrong of [null, '', 'an-internal-tokem', 'an-internal-toke', `${INTERNAL_TOKEN}n`]) expect(await ask(wrong)).toBe(404)
})

it('is off without one', async () => {
  for (const token of [null, '', INTERNAL_TOKEN]) expect(await ask(token, { INTERNAL_TOKEN: undefined })).toBe(404)
})
