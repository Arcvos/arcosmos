// An MCP client signing in instead of sending a key, end to end. The site's
// /auth (AUTH_URL, https://arcosmos.test) is the authorization server; the API's /mcp
// (MCP_URL, https://api.test/mcp in the suite) the protected resource. The client is a Client ID Metadata
// Document client, its document served by a stub (clientMetadata in src/oauth.ts).
//
// The flow, as a client such as VS Code or claude.ai runs it: discovery from the 401, the
// authorization request with PKCE and the resource, the consent page's answer, the code
// exchange, tool calls with the token, a refresh, and revoking the connection.
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterAll, beforeAll, expect, it } from 'vitest'
import app from '../../src/index.ts'
import { clientMetadata } from '../../src/oauth.ts'
import { revokeKey } from '../../src/v1/api-keys.ts'
import { apiWithBindings, closeDatabase, database, describeWithDatabase, hasDatabase } from '../helpers.ts'
import { mcpInit } from '../mcp.ts'
import { asSignedIn, deleteTestUsers, signIn, type TestSession } from '../sessions.ts'

const SITE = 'https://arcosmos.test'
const ISSUER = `${SITE}/auth`
const MCP_URL = 'https://api.test/mcp'
const SESSION_COOKIE = '__Secure-arcosmos.session_token'

/** A client of its own per run, so runs never share a registration. */
const CLIENT_ID = `https://client.example/oauth/${crypto.randomUUID()}.json`
const REDIRECT_URI = 'http://127.0.0.1:33418/callback'
const CLIENT_DOCUMENT = {
  client_id: CLIENT_ID,
  client_name: 'Example MCP client',
  redirect_uris: [REDIRECT_URI],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
}

const realFetch = clientMetadata.fetch

/**
 * The keys that sign access tokens, cleared before the suite and after it. Each is encrypted
 * with the secret that made it, and the suite has its own (vitest.config.ts): a key the dev
 * server made, under api/.dev.vars's secret, can't be read here, nor one made here there.
 * Cleared, each makes its own again when it first signs a token.
 */
const clearSigningKeys = async () => {
  if (hasDatabase) await database()`delete from auth_jwks`
}

beforeAll(async () => {
  await clearSigningKeys()
  clientMetadata.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url !== CLIENT_ID) return new Response('not found', { status: 404 })
    return Response.json(CLIENT_DOCUMENT)
  }
})

afterAll(async () => {
  clientMetadata.fetch = realFetch
  await database()`delete from auth_oauth_client where client_id in ${database()([CLIENT_ID, ...registered])}`
  await deleteTestUsers()
  await clearSigningKeys()
  await closeDatabase()
})

/** A request to the Worker, following no redirect. */
async function send(url: string, init: RequestInit = {}): Promise<Response> {
  const ctx = createExecutionContext()
  const response = await app.request(url, { redirect: 'manual', ...init }, env, ctx)
  const body = await response.arrayBuffer()
  await waitOnExecutionContext(ctx)
  return new Response(response.status === 204 || response.status === 304 ? null : body, response)
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A PKCE verifier and its S256 challenge. */
async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  return { verifier, challenge: base64url(digest) }
}

function claimsOf(jwt: string): Record<string, unknown> {
  const payload = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
  return JSON.parse(atob(payload.padEnd(payload.length + ((4 - (payload.length % 4)) % 4), '=')))
}

const cookieOf = (session: TestSession) => `${SESSION_COOKIE}=${session.cookie}`

/** The site's /auth, as a signed-in browser calls it. */
function asBrowser(session: TestSession, init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers)
  headers.set('cookie', cookieOf(session))
  headers.set('origin', SITE)
  return { ...init, headers }
}

/** The authorization request, signed in: the page it sends the browser to. */
async function authorize(session: TestSession, challenge: string, state = 'state-1', clientId = CLIENT_ID): Promise<URL> {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: 'data:read offline_access',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: MCP_URL,
  })
  const response = await send(`${ISSUER}/oauth2/authorize?${query}`, asBrowser(session))
  const location = response.headers.get('location')
  if (!location) throw new Error(`authorize answered ${response.status}: ${await response.text()}`)
  return new URL(location, SITE)
}

/** The consent page's answer: where the browser goes next, the client's redirect with a code. */
async function consent(session: TestSession, page: URL, accept = true): Promise<URL> {
  const response = await send(`${ISSUER}/oauth2/consent`, asBrowser(session, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ accept, oauth_query: page.search.slice(1) }),
  }))
  const body = await response.json() as { url?: string }
  if (!body.url) throw new Error(`consent answered ${response.status}: ${JSON.stringify(body)}`)
  return new URL(body.url)
}

async function token(form: Record<string, string>): Promise<{ status: number; body: any }> {
  const response = await send(`${ISSUER}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ client_id: CLIENT_ID, resource: MCP_URL, ...form }),
  })
  return { status: response.status, body: await response.json() }
}

/** Signs in, consents if asked, and exchanges the code: the client's tokens, and whether consent was asked. */
async function connect(session: TestSession) {
  const { verifier, challenge } = await pkce()
  let next = await authorize(session, challenge)
  const asked = next.pathname === '/oauth/consent'
  if (asked) next = await consent(session, next)
  expect(next.origin + next.pathname).toBe(REDIRECT_URI)
  expect(next.searchParams.get('state')).toBe('state-1')
  expect(next.searchParams.get('iss')).toBe(ISSUER)
  const code = next.searchParams.get('code')!
  return { asked, ...await token({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: verifier }) }
}

/** The site's key routes, for the signed-in person. */
function keysRoute(session: TestSession, path: string, init: RequestInit = {}) {
  return apiWithBindings(`/api/v1/api-keys${path}`, asSignedIn(session, init), {})
}

async function mcpWith(accessToken: string, method: string, params?: Record<string, unknown>) {
  const response = await send(MCP_URL, mcpInit(method, params, { authorization: `Bearer ${accessToken}` }))
  const text = await response.text()
  return { response, body: text ? JSON.parse(text) : null }
}

/** Clients registered by the tests (RFC 7591), removed afterwards. */
const registered: string[] = []

describeWithDatabase('OAuth for /mcp', () => {
  it('is discovered from a 401 at /mcp', async () => {
    const unauthorized = await send(MCP_URL, mcpInit('tools/list', {}, { authorization: '' }))
    expect(unauthorized.status).toBe(401)
    const challenge = unauthorized.headers.get('www-authenticate')!
    expect(challenge).toContain('resource_metadata="https://api.test/.well-known/oauth-protected-resource/mcp"')
    expect(challenge).toContain('scope="data:read"')

    const prm = await (await send('https://api.test/.well-known/oauth-protected-resource/mcp')).json() as any
    expect(prm).toMatchObject({ resource: MCP_URL, authorization_servers: [ISSUER], scopes_supported: ['data:read'] })

    const response = await send(`${SITE}/.well-known/oauth-authorization-server/auth`)
    expect(response.status).toBe(200)
    const as = await response.json() as any
    expect(as.issuer).toBe(ISSUER)
    expect(as.authorization_endpoint).toBe(`${ISSUER}/oauth2/authorize`)
    expect(as.token_endpoint).toBe(`${ISSUER}/oauth2/token`)
    expect(as.code_challenge_methods_supported).toEqual(['S256'])
    expect(as.client_id_metadata_document_supported).toBe(true)
    expect(as.authorization_response_iss_parameter_supported).toBe(true)
    expect(as.registration_endpoint).toBe(`${ISSUER}/oauth2/register`)
  })

  it('sends someone signed out to sign in, with the request signed', async () => {
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      scope: 'data:read offline_access',
      state: 'state-0',
      code_challenge: (await pkce()).challenge,
      code_challenge_method: 'S256',
      resource: MCP_URL,
    })
    const response = await send(`${ISSUER}/oauth2/authorize?${query}`, { headers: { origin: SITE } })
    const page = new URL(response.headers.get('location')!, SITE)
    expect(page.pathname).toBe('/oauth/sign-in')
    expect(page.searchParams.get('client_id')).toBe(CLIENT_ID)
    expect(page.searchParams.get('sig')).toBeTruthy()

    // The sign-in page sends the request back with the sign-in (oauth_query), and the API
    // checks its signature first. One that passes goes on to the provider, or stops for want
    // of one where none is configured.
    const signInWith = (oauthQuery: string) => send(`${ISSUER}/sign-in/social`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: SITE },
      body: JSON.stringify({ provider: 'github', callbackURL: '/api-keys', oauth_query: oauthQuery }),
    })
    const signed = page.search.slice(1)
    const tampered = signed.replace('state-0', 'state-9')
    const refused = await signInWith(tampered)
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ error: 'invalid_signature' })
    const passed = await signInWith(signed)
    expect(JSON.stringify(await passed.json())).not.toContain('invalid_signature')
  })

  it('registers a client that publishes no metadata document', async () => {
    const response = await send(`${ISSUER}/oauth2/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Registered client',
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      }),
    })
    const body = await response.json() as any
    expect(response.status, JSON.stringify(body)).toBe(201)
    registered.push(body.client_id)
    expect(body.client_secret).toBeUndefined()

    // Registering grants nothing: the person is still asked.
    const page = await authorize(await signIn(), (await pkce()).challenge, 'state-2', body.client_id)
    expect(page.pathname).toBe('/oauth/consent')
  })

  it('switches off the endpoints for managing clients and consents', async () => {
    const session = await signIn()
    for (const [path, method] of [['/oauth2/get-clients', 'GET'], ['/oauth2/create-client', 'POST'], ['/oauth2/get-consents', 'GET'], ['/oauth2/userinfo', 'GET']]) {
      const response = await send(`${ISSUER}${path}`, asBrowser(session, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined }))
      expect(response.status, path).toBe(404)
    }
  })

  it('signs in, connects, calls tools, refreshes, and stops once revoked', async () => {
    const session = await signIn('Ada Lovelace')
    const sql = database()

    // A signed-in person is sent to the consent page with the request, signed.
    const { verifier, challenge } = await pkce()
    const page = await authorize(session, challenge)
    expect(page.origin).toBe(SITE)
    expect(page.pathname).toBe('/oauth/consent')
    expect(page.searchParams.get('client_id')).toBe(CLIENT_ID)
    expect(page.searchParams.get('sig')).toBeTruthy()

    const back = await consent(session, page)
    const code = back.searchParams.get('code')!
    const exchanged = await token({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: verifier })
    expect(exchanged.status, JSON.stringify(exchanged.body)).toBe(200)
    expect(exchanged.body.token_type).toMatch(/^bearer$/i)
    expect(exchanged.body.refresh_token).toBeTruthy()

    // The access token is a JWT for /mcp alone, naming the connection.
    const claims = claimsOf(exchanged.body.access_token)
    expect(claims.iss).toBe(ISSUER)
    expect([claims.aud].flat()).toContain(MCP_URL)
    expect(claims.azp).toBe(CLIENT_ID)
    expect(claims.sub).toBe(session.userId)
    const connection = claims.arcosmos_connection as string
    const [key] = await sql`
      select k.name, k.oauth_client_id, a.personal_user_id from api_keys k join accounts a on a.id = k.account_id
      where k.id = ${connection}`
    expect(key).toEqual({ name: 'Example MCP client', oauth_client_id: CLIENT_ID, personal_user_id: session.userId })

    // Tools work with the token, and count as the connection's requests.
    const list = await mcpWith(exchanged.body.access_token, 'tools/list')
    expect(list.response.status).toBe(200)
    expect(list.body.result.tools.length).toBe(10)
    const call = await mcpWith(exchanged.body.access_token, 'tools/call', { name: 'get_object', arguments: { identifier: 'Sirius' } })
    expect(call.body.result.isError ?? false, JSON.stringify(call.body)).toBe(false)
    const [{ count }] = await sql`select coalesce(sum(requests), 0)::int as count from api_usage_daily where api_key_id = ${connection}`
    expect(count).toBeGreaterThan(0)

    // A refresh keeps the connection.
    const refreshed = await token({ grant_type: 'refresh_token', refresh_token: exchanged.body.refresh_token })
    expect(refreshed.status, JSON.stringify(refreshed.body)).toBe(200)
    expect(claimsOf(refreshed.body.access_token).arcosmos_connection).toBe(connection)

    // The keys page lists it as a connection, outside the key limit.
    const listed = await keysRoute(session, '')
    expect(listed.response.status).toBe(200)
    expect(listed.body.data).toEqual([expect.objectContaining({
      id: connection, name: 'Example MCP client', revoked_at: null, connection: { client_id: CLIENT_ID },
    })])
    expect(listed.body.metadata.active_keys).toBe(0)

    // Again, consent isn't asked: the person gave it.
    expect((await connect(session)).asked).toBe(false)

    // Revoked on the keys page, the token stops at once, and so does refreshing.
    const revoked = await keysRoute(session, `/${connection}`, { method: 'DELETE' })
    expect(revoked.response.status).toBe(200)
    expect(revoked.body.data.connection).toEqual({ client_id: CLIENT_ID })
    const [left] = await sql`
      select (select count(*) from auth_oauth_refresh_token where client_id = ${CLIENT_ID} and user_id = ${session.userId})::int as tokens,
             (select count(*) from auth_oauth_consent where client_id = ${CLIENT_ID} and user_id = ${session.userId})::int as consents`
    expect(left).toEqual({ tokens: 0, consents: 0 })
    const refused = await mcpWith(refreshed.body.access_token, 'tools/list')
    expect(refused.response.status).toBe(401)
    expect(refused.response.headers.get('www-authenticate')).toContain('error="invalid_token"')
    const again = await token({ grant_type: 'refresh_token', refresh_token: refreshed.body.refresh_token })
    expect(again.status).toBe(400)
    expect(again.body.error).toBe('invalid_grant')

    // Connecting again asks again, and makes a new connection.
    const reconnected = await connect(session)
    expect(reconnected.asked).toBe(true)
    expect(reconnected.status, JSON.stringify(reconnected.body)).toBe(200)
    const next = claimsOf(reconnected.body.access_token).arcosmos_connection
    expect(next).not.toBe(connection)
    expect((await mcpWith(reconnected.body.access_token, 'tools/list')).response.status).toBe(200)

    // Revoking the first again, as a stale page or a retry might, leaves the new one alone.
    const twice = await keysRoute(session, `/${connection}`, { method: 'DELETE' })
    expect(twice.response.status).toBe(200)
    expect(twice.body.data).toEqual(revoked.body.data)
    const still = await token({ grant_type: 'refresh_token', refresh_token: reconnected.body.refresh_token })
    expect(still.status, JSON.stringify(still.body)).toBe(200)
    expect(claimsOf(still.body.access_token).arcosmos_connection).toBe(next)
    expect((await connect(session)).asked).toBe(false)
  })

  it('stops at once when the person deletes their account, with a code still to exchange', async () => {
    const session = await signIn()
    const { body } = await connect(session)
    // Allowed again, and the app hasn't exchanged the code yet.
    const { verifier, challenge } = await pkce()
    const code = (await authorize(session, challenge)).searchParams.get('code')!
    const gone = await apiWithBindings('/account/deletion', asSignedIn(session, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: `${session.userId}@arcosmos.test` }),
    }), {})
    expect(gone.response.status, JSON.stringify(gone.body)).toBe(200)

    expect((await mcpWith(body.access_token, 'tools/list')).response.status).toBe(401)
    const refreshed = await token({ grant_type: 'refresh_token', refresh_token: body.refresh_token })
    expect(refreshed.status, JSON.stringify(refreshed.body)).toBe(400)
    const exchanged = await token({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: verifier })
    expect(exchanged.status, JSON.stringify(exchanged.body)).toBeGreaterThanOrEqual(400)
    expect(exchanged.body.access_token).toBeUndefined()
    expect(await database()`select 1 from accounts where personal_user_id = ${session.userId}`).toHaveLength(0)
    expect(await database()`select 1 from auth_verification where position(${session.userId} in value) > 0`).toHaveLength(0)
  })

  it('makes a code exchange wait for a revocation under way, then refuses it', async () => {
    const session = await signIn()
    const connection = claimsOf((await connect(session)).body.access_token).arcosmos_connection as string
    const { verifier, challenge } = await pkce()
    const code = (await authorize(session, challenge)).searchParams.get('code')!
    const sql = database()
    const waiting = () => sql`
      select 1 from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock' and query like '%from accounts where id =%for no key update%'`

    let exchanged!: ReturnType<typeof token>
    await sql.begin(async (tx) => {
      // The account is held first, so the exchange is caught wherever it is before its connection.
      await tx`select 1 from accounts where personal_user_id = ${session.userId} for no key update`
      exchanged = token({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: verifier })
      for (let tries = 0; (await waiting()).length === 0; tries++) {
        if (tries === 100) throw new Error('the exchange never waited for the account')
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      await revokeKey(tx, connection)
    })
    const refused = await exchanged
    expect(refused.status, JSON.stringify(refused.body)).toBe(400)
    expect(refused.body.error).toBe('invalid_grant')
    expect(await sql`
      select 1 from api_keys k join accounts a on a.id = k.account_id
      where a.personal_user_id = ${session.userId} and k.revoked_at is null`).toHaveLength(0)
  })

  it("forgets a code the app hasn't exchanged when its connection is revoked", async () => {
    const [session, other] = [await signIn(), await signIn()]
    const connection = claimsOf((await connect(session)).body.access_token).arcosmos_connection as string
    await connect(other)
    const codeOf = async (person: TestSession) => {
      const { verifier, challenge } = await pkce()
      const code = (await authorize(person, challenge)).searchParams.get('code')!
      return { grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: verifier }
    }
    const [mine, theirs] = [await codeOf(session), await codeOf(other)]
    expect((await keysRoute(session, `/${connection}`, { method: 'DELETE' })).response.status).toBe(200)
    expect((await token(mine)).body.error).toBe('invalid_grant')
    // Someone else's, for the same app, is untouched.
    const kept = await token(theirs)
    expect(kept.status, JSON.stringify(kept.body)).toBe(200)
  })

  it('never takes a refresh token from before a revocation, once connected again', async () => {
    const session = await signIn()
    const sql = database()
    const { body } = await connect(session)
    const connection = claimsOf(body.access_token).arcosmos_connection as string
    // What a refresh in flight leaves behind: a token written after the revocation. A minute
    // older than it is, so the person needn't be waited for.
    const [row] = await sql`
      select to_jsonb(t)::text as token from auth_oauth_refresh_token t where client_id = ${CLIENT_ID} and user_id = ${session.userId}`
    expect((await keysRoute(session, `/${connection}`, { method: 'DELETE' })).response.status).toBe(200)
    await sql`
      insert into auth_oauth_refresh_token
      select * from jsonb_populate_record(null::auth_oauth_refresh_token, ${row.token}::text::jsonb)`
    await sql`
      update auth_oauth_refresh_token set created_at = created_at - interval '1 minute'
      where client_id = ${CLIENT_ID} and user_id = ${session.userId}`

    const old = () => token({ grant_type: 'refresh_token', refresh_token: body.refresh_token })
    expect((await old()).body.error).toBe('invalid_grant')
    const again = await connect(session)
    expect(again.asked).toBe(true)
    expect((await old()).body.error).toBe('invalid_grant')
    const kept = await token({ grant_type: 'refresh_token', refresh_token: again.body.refresh_token })
    expect(kept.status, JSON.stringify(kept.body)).toBe(200)
  })

  it('refuses a token whose claims were changed', async () => {
    const session = await signIn()
    const { body } = await connect(session)
    const [header, , signature] = (body.access_token as string).split('.')
    const claims = { ...claimsOf(body.access_token), sub: 'someone-else' }
    const forged = `${header}.${base64url(new TextEncoder().encode(JSON.stringify(claims)))}.${signature}`
    const refused = await mcpWith(forged, 'tools/list')
    expect(refused.response.status).toBe(401)
    expect(refused.response.headers.get('www-authenticate')).toContain('resource_metadata=')
  })

  it('still takes an API key', async () => {
    const response = await send(MCP_URL, mcpInit('tools/list'))
    expect(response.status).toBe(200)
    expect((await response.json() as any).result.tools.length).toBe(10)
  })
})
