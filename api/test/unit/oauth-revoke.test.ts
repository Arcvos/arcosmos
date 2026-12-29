// Revoking an app's connection while the app is getting tokens, with the real authorization
// server (Better Auth's provider, set up by src/auth.ts) and the real statements that find,
// make and revoke a connection, in chosen orders. No database: the provider keeps its tables
// in memory, and `Tables` answers our few statements from the same tables, with a lock on an
// account's row and a transaction's writes unseen until it commits. That PostgreSQL does as
// `Tables` says is what test/integration/oauth.test.ts checks.
import { env } from 'cloudflare:workers'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import type { Sql, TransactionSql } from 'postgres'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { authOptions } from '../../src/auth.ts'
import { storedToken } from '../../src/oauth.ts'
import { revokeKey } from '../../src/v1/api-keys.ts'
import { sign } from '../sessions.ts'

const SITE = 'https://arcosmos.test'
const REDIRECT_URI = 'http://127.0.0.1:33418/callback'
const PERSON = 'person-1'
const ACCOUNT = 'account-1'

type Row = Record<string, any>
type Statement = 'account' | 'lock' | 'consent' | 'connection' | 'insert' | 'refresh' | 'revoke' | 'forget' | 'commit'

function gate() {
  let open!: () => void
  const opened = new Promise<void>((resolve) => { open = resolve })
  return { open, opened }
}

/** The database: the provider's tables, api_keys, and the statements we send ourselves. */
class Tables {
  readonly rows: Record<string, Row[]> = { api_keys: [] }
  /** Runs after a statement has read what it reads, before its caller gets the answer. */
  after: (statement: Statement) => Promise<void> | void = () => {}
  private lock: Promise<void> = Promise.resolve()

  constructor() {
    const models = [
      'auth_user', 'auth_session', 'auth_account', 'auth_verification', 'auth_jwks', 'auth_oauth_client',
      'auth_oauth_consent', 'auth_oauth_refresh_token', 'auth_oauth_access_token', 'auth_oauth_resource',
      'auth_oauth_client_resource', 'auth_oauth_client_assertion',
    ]
    for (const model of models) this.rows[model] = []
  }

  live() {
    return this.rows.api_keys.filter((k) => !k.revoked_at)
  }

  sql(): Sql {
    return Object.assign(this.client(null), {
      begin: async (run: (tx: TransactionSql) => Promise<unknown>) => {
        const tx = { writes: [] as (() => void)[], unlock: null as (() => void) | null }
        let answer: unknown
        try {
          answer = await run(this.client(tx) as unknown as TransactionSql)
          for (const write of tx.writes) write()
        } finally {
          tx.unlock?.()
        }
        await this.after('commit')
        return answer
      },
    }) as unknown as Sql
  }

  private client(tx: { writes: (() => void)[]; unlock: (() => void) | null } | null) {
    return (strings: TemplateStringsArray | string[], ...values: any[]) => {
      if (!('raw' in strings)) return { text: strings.join(', '), values: [] }
      let text = ''
      const params: any[] = []
      strings.forEach((part, i) => {
        text += part
        if (i >= values.length) return
        if (values[i]?.text === undefined) { text += '?'; params.push(values[i]) }
        else { text += values[i].text; params.push(...values[i].values) }
      })
      text = text.replace(/\s+/g, ' ').trim()
      // Sent only when awaited, as postgres.js sends it: a fragment never is.
      return {
        text, values: params,
        then: (resolve: (rows: Row[]) => void, reject: (err: unknown) => void) =>
          this.run(text, params, tx).then(resolve, reject),
      }
    }
  }

  private async run(text: string, p: any[], tx: Parameters<Tables['client']>[0]): Promise<Row[]> {
    const { rows } = this
    const write = (change: () => void) => (tx ? tx.writes.push(change) : change())
    const answer = async (statement: Statement, found: Row[]) => {
      await this.after(statement)
      return found
    }
    if (text.startsWith('select a.id, a.name, m.role')) {
      return answer('account', p[1] === PERSON ? [{ id: ACCOUNT, name: 'Ada', role: 'owner' }] : [])
    }
    if (/^select 1 from accounts .* for no key update$/.test(text)) {
      const before = this.lock
      const { open, opened } = gate()
      this.lock = before.then(() => opened)
      tx!.unlock = open
      await before
      return answer('lock', [{}])
    }
    if (text.startsWith('select 1 from auth_oauth_consent')) {
      return answer('consent', rows.auth_oauth_consent.filter((c) => c.client_id === p[0] && c.user_id === p[1]))
    }
    if (text.startsWith('select id from api_keys where account_id = ?')) {
      return answer('connection', this.live().filter((k) => k.account_id === p[0] && k.oauth_client_id === p[1]))
    }
    if (text.startsWith('insert into api_keys')) {
      const [account_id, name, prefix, , oauth_client_id] = p
      const made = { id: crypto.randomUUID(), account_id, name, prefix, oauth_client_id, created_at: new Date(), revoked_at: null }
      write(() => { rows.api_keys.push(made) })
      return answer('insert', [made])
    }
    if (text.startsWith('select k.id from api_keys k join accounts')) {
      const dated = text.includes('and t.created_at >= c.created_at - ?::interval')
      const [user, client, token] = [p[0], p.at(-2), p.at(-1)]
      if (dated) expect(p[1]).toBe('1 second')
      const consent = rows.auth_oauth_consent.find((c) => c.client_id === client && c.user_id === user)
      const presented = rows.auth_oauth_refresh_token.find((t) => t.token === token && t.client_id === client && t.user_id === user)
      const good = consent && presented && (!dated || +presented.created_at >= +consent.created_at - 1000)
      return answer('refresh', good ? this.live().filter((k) => k.oauth_client_id === client) : [])
    }
    if (text.startsWith('update api_keys set revoked_at')) {
      const key = this.live().find((k) => k.id === p[0])
      if (!key) return answer('revoke', [])
      write(() => { key.revoked_at = new Date() })
      return answer('revoke', [{ ...key, revoked_at: new Date() }])
    }
    if (text.startsWith('select id, name, prefix')) return rows.api_keys.filter((k) => k.id === p[0])
    const forgets = /^delete from (auth_oauth_\w+) where client_id = \?/.exec(text)
    if (forgets) {
      write(() => { rows[forgets[1]] = rows[forgets[1]].filter((r) => r.client_id !== p[0] || r.user_id !== PERSON) })
      return answer('forget', [])
    }
    if (text.startsWith('delete from auth_verification')) {
      write(() => {
        rows.auth_verification = rows.auth_verification.filter((v) =>
          !(v.value.includes(p[0]) && v.value.includes(`"userId":${JSON.stringify(PERSON)}`)))
      })
      return answer('forget', [])
    }
    throw new Error(`a statement this test doesn't know: ${text}`)
  }
}

let tables: Tables
let cookie: string
let clientId: string

/** The authorization server, as each request builds it, over the tables. */
function send(path: string, init: RequestInit = {}) {
  const auth = betterAuth({
    ...authOptions(env as Parameters<typeof authOptions>[0], tables.sql(), true),
    database: memoryAdapter(tables.rows),
  })
  return auth.handler(new Request(`${SITE}/auth${path}`, init))
}

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit =>
  ({ method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify(body) })
const browser = () => ({ cookie: `__Secure-arcosmos.session_token=${cookie}`, origin: SITE })

const VERIFIER = 'a-verifier-of-at-least-forty-three-characters-long'

/** The person allows the app, where it asks: the code it gets. */
async function allow(): Promise<{ code: string; asked: boolean }> {
  const query = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT_URI, scope: 'data:read offline_access',
    state: 'state', code_challenge: await storedToken(VERIFIER), code_challenge_method: 'S256', resource: env.MCP_URL!,
  })
  const response = await send(`/oauth2/authorize?${query}`, { headers: browser() })
  let next = new URL(response.headers.get('location')!, SITE)
  const asked = next.pathname === '/oauth/consent'
  if (asked) {
    const answer = await send('/oauth2/consent', json({ accept: true, oauth_query: next.search.slice(1) }, browser()))
    next = new URL((await answer.json() as { url: string }).url)
  }
  return { code: next.searchParams.get('code')!, asked }
}

async function token(form: Record<string, string>) {
  const response = await send('/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, resource: env.MCP_URL!, ...form }),
  })
  return { status: response.status, body: await response.json() as Row }
}
const exchange = (code: string) =>
  token({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, code_verifier: VERIFIER })
const refresh = (refreshToken: string) => token({ grant_type: 'refresh_token', refresh_token: refreshToken })
const revoke = (id: string) => tables.sql().begin((tx) => revokeKey(tx, id))
const connectionOf = ({ body }: { body: Row }): string =>
  JSON.parse(atob(body.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).arcosmos_connection
const minutesPass = () => vi.setSystemTime(Date.now() + 60_000)

/** Signed in, allowed and connected. */
async function connect() {
  const { code, asked } = await allow()
  const tokens = await exchange(code)
  expect(tokens.status, JSON.stringify(tokens.body)).toBe(200)
  return { asked, connection: connectionOf(tokens), refreshToken: tokens.body.refresh_token as string }
}

/** What must hold once a revocation has won: nothing live, and nothing kept that works, even later. */
async function expectRevoked(leftBehind: string[]) {
  expect(tables.live()).toEqual([])
  expect(tables.rows.auth_oauth_consent).toEqual([])
  for (const old of leftBehind) expect((await refresh(old)).body.error).toBe('invalid_grant')
  minutesPass()
  const again = await connect()
  expect(again.asked).toBe(true)
  for (const old of leftBehind) expect((await refresh(old)).body.error).toBe('invalid_grant')
  const kept = await refresh(again.refreshToken)
  expect(kept.status, JSON.stringify(kept.body)).toBe(200)
  expect(connectionOf(kept)).toBe(again.connection)
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') })
  tables = new Tables()
  const now = new Date()
  tables.rows.auth_user.push({ id: PERSON, name: 'Ada', email: 'ada@example.com', email_verified: true, created_at: now, updated_at: now })
  tables.rows.auth_session.push({
    id: 'session-1', token: 'session-token', user_id: PERSON, expires_at: new Date('2027-01-08T00:00:00Z'), created_at: now, updated_at: now,
  })
  cookie = await sign('session-token')
  const registered = await send('/oauth2/register', json({
    client_name: 'An app', redirect_uris: [REDIRECT_URI], grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'], token_endpoint_auth_method: 'none',
  }))
  clientId = (await registered.json() as { client_id: string }).client_id
  expect(clientId).toBeTruthy()
})
afterEach(() => { vi.useRealTimers() })

it('stores tokens as the provider does by default, so those from before still work', async () => {
  // SHA-256 of "abc" (FIPS 180-2), in base64url without padding.
  expect(await storedToken('abc')).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0')
})

it('connects, refreshes and connects again without asking', async () => {
  const first = await connect()
  expect(first.asked).toBe(true)
  minutesPass()
  const refreshed = await refresh(first.refreshToken)
  expect(refreshed.status, JSON.stringify(refreshed.body)).toBe(200)
  expect(connectionOf(refreshed)).toBe(first.connection)
  expect((await refresh(refreshed.body.refresh_token)).status).toBe(200)
  const second = await connect()
  expect(second).toMatchObject({ asked: false, connection: first.connection })
  expect(tables.live()).toHaveLength(1)
})

it('refuses a code exchange when the revocation comes just before its connection', async () => {
  const { connection, refreshToken } = await connect()
  const { code } = await allow()
  tables.after = async (statement) => {
    if (statement !== 'account') return
    tables.after = () => {}
    await revoke(connection)
  }
  expect((await exchange(code)).body.error).toBe('invalid_grant')
  await expectRevoked([refreshToken])
})

it('makes a code exchange wait for a revocation under way, then refuses it', async () => {
  const { connection, refreshToken } = await connect()
  const { code } = await allow()
  const [revoking, commit, exchanging] = [gate(), gate(), gate()]
  tables.after = async (statement) => {
    if (statement === 'revoke') { revoking.open(); await commit.opened }
    if (statement === 'account') exchanging.open()
  }
  const revocation = revoke(connection)
  await revoking.opened
  let answered = false
  const exchanged = exchange(code).finally(() => { answered = true })
  await exchanging.opened
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(answered).toBe(false)
  commit.open()
  await revocation
  expect((await exchanged).body.error).toBe('invalid_grant')
  await expectRevoked([refreshToken])
})

it('leaves nothing that works of a code exchange just past its connection', async () => {
  const { connection, refreshToken } = await connect()
  const { code } = await allow()
  // Once the exchange lets go of the account, and before the provider writes its tokens.
  tables.after = async (statement) => {
    if (statement !== 'commit') return
    tables.after = () => {}
    await revoke(connection)
  }
  const exchanged = await exchange(code)
  // Its refresh token was written after the revocation had deleted the others.
  expect(connectionOf(exchanged)).toBe(connection)
  expect(tables.rows.auth_oauth_refresh_token).toHaveLength(1)
  await expectRevoked([refreshToken, exchanged.body.refresh_token])
})

it('refuses a refresh when the revocation comes just after its connection', async () => {
  const { connection, refreshToken } = await connect()
  // The provider has read the token and has its connection, and next marks the token used.
  tables.after = async (statement) => {
    if (statement !== 'refresh') return
    tables.after = () => {}
    await revoke(connection)
  }
  expect((await refresh(refreshToken)).body.error).toBe('invalid_grant')
  await expectRevoked([refreshToken])
})

it('never honours a token written after its connection was revoked, whatever comes later', async () => {
  const { connection, refreshToken } = await connect()
  const [row] = tables.rows.auth_oauth_refresh_token
  await revoke(connection)
  // What a refresh caught between rotating the old token and writing the new one leaves.
  tables.rows.auth_oauth_refresh_token.push({ ...row, id: 'left-behind' })
  await expectRevoked([refreshToken])
  expect(tables.rows.auth_oauth_refresh_token.some((t) => t.id === 'left-behind')).toBe(true)
})

it("forgets a code the app hasn't exchanged", async () => {
  const { connection } = await connect()
  const { code } = await allow()
  await revoke(connection)
  expect(tables.rows.auth_verification).toEqual([])
  expect((await exchange(code)).body.error).toBe('invalid_grant')
  await expectRevoked([])
})
