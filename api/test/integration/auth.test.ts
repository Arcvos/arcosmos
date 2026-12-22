// Sign-in (src/auth.ts), as the website relays it: Better Auth's routes under /auth, on
// the site's origin (AUTH_URL, https://arcosmos.test in the suite), against the auth_
// tables. A provider's own pages can't be reached from a test, so signing in stops at the
// redirect to it; sessions are written straight to the database (test/sessions.ts).
import { afterAll, expect, it } from 'vitest'
import { apiWithBindings, closeDatabase, database, describeWithDatabase } from '../helpers.ts'
import { deleteTestUsers, signIn } from '../sessions.ts'

const SITE = 'https://arcosmos.test'
/** The session cookie's name for an https origin. */
const SESSION_COOKIE = '__Secure-arcosmos.session_token'

afterAll(async () => {
  await deleteTestUsers()
  await closeDatabase()
})

/** A request to the site's /auth/* routes, as the website relays it. */
function auth(path: string, init: RequestInit = {}, bindings: Partial<Cloudflare.Env> = {}) {
  return apiWithBindings(`/auth${path}`, init, bindings, SITE)
}

describeWithDatabase('the session', () => {
  it('is read from its cookie, with the person it belongs to', async () => {
    const session = await signIn('Grace Hopper')
    const { response, body } = await auth('/get-session', { headers: { cookie: `${SESSION_COOKIE}=${session.cookie}` } })
    expect(response.status).toBe(200)
    expect(body.user).toMatchObject({ id: session.userId, name: 'Grace Hopper', emailVerified: false })
    expect(body.session.token).toBe(session.token)
  })

  it('is null without a cookie', async () => {
    const { response, body } = await auth('/get-session')
    expect(response.status).toBe(200)
    expect(body).toBeNull()
  })

  it('ends on signing out', async () => {
    const session = await signIn()
    const { response } = await auth('/sign-out', {
      method: 'POST',
      headers: { cookie: `${SESSION_COOKIE}=${session.cookie}`, origin: SITE, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(response.status).toBe(200)
    const rows = await database()`select 1 from auth_session where token = ${session.token}`
    expect(rows).toEqual([])
  })
})

describeWithDatabase('signing in with a provider', () => {
  it('sends the browser to the provider, with the site\'s own callback', async () => {
    const { response, body } = await auth('/sign-in/social', {
      method: 'POST',
      headers: { origin: SITE, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'github', callbackURL: '/api-keys' }),
    }, { GITHUB_CLIENT_ID: 'test-client', GITHUB_CLIENT_SECRET: 'test-secret' })
    expect(response.status, JSON.stringify(body)).toBe(200)
    const url = new URL(body.url)
    expect(url.origin).toBe('https://github.com')
    expect(url.searchParams.get('client_id')).toBe('test-client')
    expect(url.searchParams.get('redirect_uri')).toBe(`${SITE}/auth/callback/github`)
  })

  it('refuses a provider that isn\'t configured', async () => {
    const { response } = await auth('/sign-in/social', {
      method: 'POST',
      headers: { origin: SITE, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'google' }),
    }, { GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' })
    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(response.status).toBeLessThan(500)
  })
})

// The labs' host signs people in on its own (src/auth.ts): labs. before the site's host, with
// its own cookie and callbacks, reaching the same people.
const LABS = 'https://labs.arcosmos.test'

/** A request to the labs' /auth/* routes, as the website relays them. */
function labsAuth(path: string, init: RequestInit = {}, bindings: Partial<Cloudflare.Env> = {}) {
  return apiWithBindings(`/auth${path}`, init, bindings, LABS)
}

const SOCIAL = (provider: string) => ({
  method: 'POST',
  headers: { origin: LABS, 'content-type': 'application/json' },
  body: JSON.stringify({ provider, callbackURL: '/classroom' }),
})

describeWithDatabase('signing in on the labs\' host', () => {
  it('reads the session from the labs\' own cookie', async () => {
    const session = await signIn('Ada Lovelace')
    const { response, body } = await labsAuth('/get-session', { headers: { cookie: `${SESSION_COOKIE}=${session.cookie}` } })
    expect(response.status).toBe(200)
    expect(body.user).toMatchObject({ id: session.userId, name: 'Ada Lovelace' })
  })

  it('sends the browser to the provider with the labs\' own callback', async () => {
    const { response, body } = await labsAuth('/sign-in/social', SOCIAL('github'),
      { GITHUB_CLIENT_ID: 'test-client', GITHUB_CLIENT_SECRET: 'test-secret' })
    expect(response.status, JSON.stringify(body)).toBe(200)
    const url = new URL(body.url)
    expect(url.searchParams.get('client_id')).toBe('test-client')
    expect(url.searchParams.get('redirect_uri')).toBe(`${LABS}/auth/callback/github`)
  })

  it('takes GitHub credentials of its own where it has them, and the site keeps its own', async () => {
    const bindings = {
      GITHUB_CLIENT_ID: 'test-client', GITHUB_CLIENT_SECRET: 'test-secret',
      LABS_GITHUB_CLIENT_ID: 'labs-client', LABS_GITHUB_CLIENT_SECRET: 'labs-secret',
    } as Partial<Cloudflare.Env>
    const labs = await labsAuth('/sign-in/social', SOCIAL('github'), bindings)
    expect(new URL(labs.body.url).searchParams.get('client_id')).toBe('labs-client')
    const site = await auth('/sign-in/social', {
      ...SOCIAL('github'),
      headers: { origin: SITE, 'content-type': 'application/json' },
    }, bindings)
    expect(new URL(site.body.url).searchParams.get('client_id')).toBe('test-client')
  })

  it('is no authorization server for apps', async () => {
    const metadata = await apiWithBindings('/.well-known/oauth-authorization-server/auth', {}, {}, LABS)
    expect(metadata.response.status).toBe(404)
    const authorize = await labsAuth('/oauth2/authorize?client_id=x&response_type=code')
    expect(authorize.response.status).toBe(404)
  })
})
