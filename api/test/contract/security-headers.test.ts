// The security headers of every answer (src/security-headers.ts). None of this reads the
// database.
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

const get = (path: string, init: RequestInit = {}, origin = 'https://api.test') =>
  exports.default.fetch(new Request(`${origin}${path}`, { redirect: 'manual', ...init }))

describe('security headers', () => {
  it('are on every kind of answer: data, refusals, unknown paths, preflights and sign-in', async () => {
    const answers: [string, RequestInit][] = [
      ['/', {}],
      ['/api/v1/openapi.json', {}],
      ['/api/v1/catalogs', {}],
      ['/api/v1/catalogs', { method: 'OPTIONS', headers: { origin: 'https://example.org', 'access-control-request-method': 'GET' } }],
      ['/api/v1/docs', {}],
      ['/api/nowhere', {}],
      ['/nowhere', {}],
      ['/mcp', { method: 'POST', body: '{}' }],
      ['/auth/get-session', {}],
      ['/classroom', {}],
      ['/webhooks/stripe', { method: 'POST', body: '{}' }],
      ['/internal/gaia/cone', {}],
    ]
    for (const [path, init] of answers) {
      const { headers } = await get(path, init)
      const name = `${init.method ?? 'GET'} ${path}`
      expect(headers.get('content-security-policy'), name).toMatch(/^default-src 'none';.*frame-ancestors 'none'$/)
      expect(headers.get('x-frame-options'), name).toBe('DENY')
      expect(headers.get('x-content-type-options'), name).toBe('nosniff')
      expect(headers.get('strict-transport-security'), name).toBe('max-age=31536000')
    }
  })

  it('leave HSTS out over http, as in development', async () => {
    const { headers } = await get('/', {}, 'http://localhost:8787')
    expect(headers.has('strict-transport-security')).toBe(false)
  })

  it('let the reference page run its own scripts only, the CDN\'s by its hash', async () => {
    const nonces = new Set<string>()
    for (let i = 0; i < 2; i++) {
      const page = await get('/api/v1/docs')
      const nonce = /script-src 'nonce-([0-9a-f]{32})';/.exec(page.headers.get('content-security-policy')!)?.[1]
      expect(nonce).toBeDefined()
      nonces.add(nonce!)
      const scripts = (await page.text()).match(/<script[^>]*>/g)!
      expect(scripts).toHaveLength(2)
      for (const script of scripts) expect(script).toContain(`nonce="${nonce}"`)
      expect(scripts[0]).toMatch(/src="https:\/\/cdn\.jsdelivr\.net\/[^"]+" integrity="sha384-[^"]+" crossorigin="anonymous"/)
    }
    expect(nonces.size).toBe(2)
  })
})
