import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { ACCOUNT_BASE, account } from './account/index.ts'
import { AUTH_BASE, handleAuth, protectedResourceMetadata, type AuthBindings } from './auth.ts'
import { BILLING_BASE, billing } from './billing/index.ts'
import type { BillingBindings } from './billing/stripe.ts'
import { stripeWebhook, WEBHOOK_PATH } from './billing/webhook.ts'
import { CLASSROOM_BASE, classroom } from './classroom/index.ts'
import { scheduled } from './classroom/names.ts'
import type { DatabaseBindings } from './db.ts'
import { GaiaCatalog } from './gaia/catalog.ts'
import { r2Store } from './gaia/store.ts'
import { MCP_PATH, serveMcp } from './mcp/server.ts'
import { securityHeaders } from './security-headers.ts'
import { SURVEY_BASE, survey } from './survey/index.ts'
import { routes as v1, V1_BASE } from './v1/index.ts'
import { QUOTA_HEADERS } from './v1/quota.ts'
import type { Limiter, RateLimitBindings } from './v1/rate-limit.ts'

type Bindings = DatabaseBindings & RateLimitBindings & AuthBindings & BillingBindings & {
  /** Sign-in traffic per visitor address (handleAuth). */
  RL_SIGN_IN: Limiter
  CATALOGS: R2Bucket
  /** Enables /internal routes when set; requests must send it as x-internal-token. */
  INTERNAL_TOKEN?: string
}

const app = new Hono<{ Bindings: Bindings }>()

// First, so every answer takes them: errors, preflights and unknown paths too.
app.use('*', securityHeaders)

app.get('/', (c) => c.text(`Arcosmos API. Documentation: ${V1_BASE}/docs`))

// Any site may call the public API from a browser: it serves public data and uses no cookies.
// The frontend's API reference (/docs/api) sends its "Try it" requests this way. Registered
// before the routes so it answers preflight requests. The quota headers and Retry-After are
// exposed, so a browser client can read where its account stands.
app.use(`${V1_BASE}/*`, cors({ exposeHeaders: [...QUOTA_HEADERS, 'Retry-After'] }))

// Sign-in (auth.ts). The website relays its own /auth/* requests here over the service
// binding; this Worker answers them only for the site's origin, never as the API's.
app.on(['GET', 'POST'], `${AUTH_BASE}/*`, (c) => handleAuth(c.req.raw, c.env, c.executionCtx))

// OAuth discovery for /mcp (oauth.ts). The authorization server's metadata (RFC 8414) is
// the issuer's, the site's /auth, which MCP clients look for at this path on the site; the
// site relays it like the rest of /auth. The protected resource metadata (RFC 9728) is the
// API's, at the path RFC 9728 derives from /mcp. Both are 404s without MCP_URL.
app.get(`/.well-known/oauth-authorization-server${AUTH_BASE}`, (c) => handleAuth(c.req.raw, c.env, c.executionCtx))
app.get(`/.well-known/oauth-protected-resource${MCP_PATH}`, (c) => {
  const metadata = protectedResourceMetadata(c.env)
  return metadata ? c.json(metadata, 200, { 'Cache-Control': 'public, max-age=3600' }) : c.notFound()
})

// Stripe's webhook (billing/webhook.ts). It takes no API key: Stripe signs each request.
app.post(WEBHOOK_PATH, (c) => stripeWebhook(c.req.raw, c.env, c.executionCtx))

// --- Internal: Gaia tile read-path benchmark (prototype, not part of the public API) ---

const internal = new Hono<{ Bindings: Bindings }>()

/**
 * Whether two secrets are the same, in a time that says nothing of where they differ. Their
 * hashes are compared, since the comparison needs equal lengths.
 */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
  return crypto.subtle.timingSafeEqual(x, y)
}

internal.use('*', async (c, next) => {
  const token = c.env.INTERNAL_TOKEN
  if (!token || !await sameSecret(c.req.header('x-internal-token') ?? '', token)) return c.notFound()
  await next()
})

const GAIA_PROTOTYPE_PREFIX = 'catalogs/gaia/dr3/prototype'
// The layout chosen for the full load: 25,000-row groups, Snappy.
const DEFAULT_VARIANT = 'rg-25000-snappy'
const catalogs = new Map<string, Promise<GaiaCatalog>>()

function gaiaCatalog(bucket: R2Bucket, variant: string): Promise<GaiaCatalog> {
  if (!/^rg-\d+-(zstd|snappy)$/.test(variant)) throw new RangeError(`unknown variant ${variant}`)
  let catalog = catalogs.get(variant)
  if (!catalog) {
    catalog = GaiaCatalog.open(r2Store(bucket), `${GAIA_PROTOTYPE_PREFIX}/${variant}`)
    catalog.catch(() => catalogs.delete(variant))
    catalogs.set(variant, catalog)
  }
  return catalog
}

function numberParam(value: string | undefined, name: string, min: number, max: number): number {
  const n = Number(value)
  if (value === undefined || !Number.isFinite(n) || n < min || n > max) {
    throw new RangeError(`${name} must be a number from ${min} to ${max}`)
  }
  return n
}

internal.onError((err, c) => {
  if (err instanceof RangeError) return c.json({ error: err.message }, 400)
  console.error(err)
  return c.json({ error: 'internal error', detail: String(err) }, 500)
})

internal.get('/gaia/cone', async (c) => {
  const ra = numberParam(c.req.query('ra'), 'ra', 0, 360)
  const dec = numberParam(c.req.query('dec'), 'dec', -90, 90)
  const radiusArcsec = numberParam(c.req.query('radius_arcsec'), 'radius_arcsec', 0.001, 7200)
  const limit = Math.floor(numberParam(c.req.query('limit') ?? '100', 'limit', 0, 10_000))
  const variant = c.req.query('variant') ?? DEFAULT_VARIANT
  const catalog = await gaiaCatalog(c.env.CATALOGS, variant)
  const result = await catalog.coneSearch({ ra, dec, radiusDeg: radiusArcsec / 3600, limit })
  return c.json({ variant, query: { ra, dec, radius_arcsec: radiusArcsec, limit }, ...result })
})

internal.get('/gaia/source/:id', async (c) => {
  const id = c.req.param('id')
  if (!/^\d{1,19}$/.test(id)) throw new RangeError('source id must be a Gaia DR3 source_id')
  const variant = c.req.query('variant') ?? DEFAULT_VARIANT
  const catalog = await gaiaCatalog(c.env.CATALOGS, variant)
  return c.json({ variant, source_id: id, ...(await catalog.bySourceId(BigInt(id))) })
})

app.route('/internal', internal)

// The classroom (classroom/index.ts), billing (billing/index.ts), the survey
// (survey/index.ts) and deleting an account (account/index.ts): the website's own routes. They
// aren't v1's, so they're in no OpenAPI document.
const routes = app.route(V1_BASE, v1).route(CLASSROOM_BASE, classroom).route(BILLING_BASE, billing)
  .route(SURVEY_BASE, survey).route(ACCOUNT_BASE, account)

// The MCP endpoint (mcp/server.ts). Its tools call the routes above through this app, in
// the same Worker, with this request's bindings and context.
app.all(MCP_PATH, (c) => serveMcp(c.req.raw, async (request) => app.fetch(request, c.env, c.executionCtx), c.env, c.executionCtx))

app.notFound((c) =>
  c.req.path.startsWith('/api/')
    ? c.json({ error: { code: 'not_found', message: `There is no endpoint at ${c.req.path}.` } }, 404)
    : c.text('Not Found', 404))

/** The route types, for typed clients (Hono RPC) such as the frontend's server functions. */
export type AppType = typeof routes

// `scheduled` is the cron trigger's: once a day, it deletes the student names whose time is up.
export default Object.assign(app, { scheduled })
