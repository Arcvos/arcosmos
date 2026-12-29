// How often /mcp reads its signing keys when tokens name keys it doesn't have, with the
// verifier as withAccessToken (src/auth.ts) sets it up. The limit is the library's own
// (@better-auth/core), so an upgrade that dropped it would fail here.
import { createMcpProtectedRequestHandler } from '@better-auth/mcp'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { oauthIssuer, verifierOptions } from '../../src/auth.ts'

const ENV = { AUTH_URL: 'https://arcosmos.test', MCP_URL: 'https://api.test/mcp' }

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A signing key, and tokens for /mcp signed by it. */
async function signer(kid: string) {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair
  const { kty, crv, x } = await crypto.subtle.exportKey('jwk', pair.publicKey) as JsonWebKey
  const part = (value: object) => base64url(new TextEncoder().encode(JSON.stringify(value)))
  return {
    jwk: { kty, crv, x, kid, alg: 'EdDSA' },
    token: async () => {
      const iat = Math.floor(Date.now() / 1000)
      const signed = `${part({ alg: 'EdDSA', kid })}.${part({
        iss: oauthIssuer(ENV), aud: ENV.MCP_URL, sub: 'person', azp: 'client', scope: 'data:read', iat, exp: iat + 3600,
      })}`
      return `${signed}.${base64url(new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(signed))))}`
    },
  }
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') }) })
afterEach(() => { vi.useRealTimers() })

it('reads the keys again at most once in 30 seconds for keys it lacks, and then knows a new one', async () => {
  const [current, next, invented] = await Promise.all([signer('current'), signer('next'), signer('invented')])
  let published = [current.jwk]
  let reads = 0
  const verify = createMcpProtectedRequestHandler(
    verifierOptions(ENV, async () => (reads++, { keys: published }), {}),
    async () => new Response('ok'),
  )
  const status = async (token: string) =>
    (await verify(new Request(ENV.MCP_URL, { method: 'POST', headers: { authorization: `Bearer ${token}` } }))).status

  expect(await status(await current.token())).toBe(200)
  expect(reads).toBe(1)

  for (let i = 0; i < 20; i++) expect(await status(await invented.token())).toBe(401)
  expect(reads).toBe(2)
  expect(await status(await current.token())).toBe(200)

  // The key is rotated while invented ones keep coming: known within 30 seconds.
  published = [next.jwk, current.jwk]
  vi.setSystemTime(Date.now() + 30_000)
  expect(await status(await next.token())).toBe(200)
  expect(reads).toBe(3)
  for (let i = 0; i < 20; i++) expect(await status(await invented.token())).toBe(401)
  expect(reads).toBe(3)
})
