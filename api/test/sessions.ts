// Signed-in people for the tests, without Google or GitHub: a user and a session written
// straight to the database, and the session cookie a browser would hold for it, signed as
// Better Auth signs it (HMAC-SHA256 of the token, base64, percent-encoded). The API sees
// the cookie in X-Arcosmos-Session, sent with a first-party key, as the website sends it.
//
// Each test signs in its own person, so their accounts, and their key limits, are their
// own. deleteTestUsers removes them all, with their accounts, keys and requests.
import { env } from 'cloudflare:workers'
import { CLIENT_KEY } from './fixture-keys.ts'
import { database, withKey } from './helpers.ts'

export interface TestSession {
  userId: string
  /** The signed session cookie's value, as a browser would send it. */
  cookie: string
  /** The session's token, as auth_session stores it. */
  token: string
}

const users: string[] = []

/** The session cookie for a session's token. */
export async function sign(token: string): Promise<string> {
  const secret = env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set (vitest.config.ts sets it)')
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token)))
  return encodeURIComponent(`${token}.${btoa(String.fromCharCode(...signature))}`)
}

function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** A new user with a live session, as if they had just signed in. */
export async function signIn(name = 'Test User'): Promise<TestSession> {
  const sql = database()
  const userId = `test-${randomId()}`
  const token = randomId()
  users.push(userId)
  await sql`insert into auth_user (id, name, email) values (${userId}, ${name}, ${`${userId}@arcosmos.test`})`
  await sql`
    insert into auth_session (id, token, user_id, expires_at)
    values (${randomId()}, ${token}, ${userId}, now() + interval '1 day')`
  return { userId, token, cookie: await sign(token) }
}

/** `init` as the website sends it for a signed-in person: its first-party key and their session. */
export function asSignedIn(session: Pick<TestSession, 'cookie'>, init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers)
  headers.set('x-arcosmos-session', session.cookie)
  return withKey(CLIENT_KEY, { ...init, headers })
}

/** Removes every user signed in by this file, with their accounts, keys and usage. */
export async function deleteTestUsers(): Promise<void> {
  if (!users.length) return
  const sql = database()
  // A request is counted after its response, so the last few counts may still be on their
  // way and collide with the deletes. Try again (as setup.ts).
  for (let attempt = 1; ; attempt++) {
    try {
      await sql.begin(async (tx) => {
        // The keys' daily counts go with them (on delete cascade).
        await tx`
          delete from api_keys where account_id in (
            select id from accounts where personal_user_id in ${tx(users)})`
        await tx`delete from accounts where personal_user_id in ${tx(users)}`
        await tx`delete from auth_user where id in ${tx(users)}`
      })
      break
    } catch (err) {
      if (attempt === 5) throw err
      await new Promise((resolve) => setTimeout(resolve, 200 * attempt))
    }
  }
  users.length = 0
}
