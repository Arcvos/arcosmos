// The security headers of every answer this Worker gives (index.ts). Its answers are data
// for programs, so by default the policy lets a browser that opens one load nothing, and
// nothing may frame it. A route that serves a page sets its own Content-Security-Policy, which
// is kept: /api/v1/docs (docsPolicy). The site sets its own on what it relays from here
// (/auth), so these reach a browser only from the API's own host.
//
// Any site may still call /api/v1 from a browser (CORS): none of these headers limits that.
// HSTS names this host alone, with no includeSubDomains and no preload.
import type { MiddlewareHandler } from 'hono'

const DATA_POLICY = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next()
  // c.header copies an answer whose headers can't be changed (a cached one, a redirect).
  if (!c.res.headers.has('Content-Security-Policy')) c.header('Content-Security-Policy', DATA_POLICY)
  c.header('X-Frame-Options', 'DENY')
  c.header('X-Content-Type-Options', 'nosniff')
  if (!c.res.headers.has('Referrer-Policy')) c.header('Referrer-Policy', 'no-referrer')
  if (new URL(c.req.url).protocol === 'https:') c.header('Strict-Transport-Security', 'max-age=31536000')
}

/** 128 random bits as hex: what a policy and the inline scripts it allows both carry. */
export function newNonce(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The policy of Scalar's page at /api/v1/docs: its one script from the CDN and the inline one
 * that starts it, both by nonce, and requests to this API alone. Scalar writes its styles in
 * the page, so inline styles are allowed.
 */
export function docsPolicy(nonce: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "style-src 'unsafe-inline'",
    "font-src https://fonts.scalar.com data:",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}
