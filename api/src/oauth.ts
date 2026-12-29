// OAuth sign-in for MCP clients: Better Auth as the authorization server, on the site's
// origin like the rest of sign-in, so a client such as claude.ai or VS Code sends the person
// to arcosmos.space to sign in and allow it, then calls /mcp with an access token instead of
// a pasted key. On only where MCP_URL is set (wrangler.jsonc).
//
// - The plugins: `jwt` signs the access tokens; `mcp` is Better Auth's OAuth 2.1 provider
//   set up for MCP (tokens bound to the /mcp resource); `cimd` lets a client register by
//   naming a URL as its client id (Client ID Metadata Documents), which MCP's 2026-07-28
//   revision prefers. Clients that don't publish one register themselves (RFC 7591).
// - Each grant is a connection, stored as a key (api_keys.oauth_client_id): one per account
//   and client. The access token names it, and /mcp acts as that key, so usage, rate limits,
//   the quota, the requests dataset and revocation work as for any key. The key's secret is
//   random and never shown: only its hash is stored, as for every key.
import { cimd } from '@better-auth/cimd'
import { mcp } from '@better-auth/mcp'
import { jwt } from 'better-auth/plugins'
import { APIError } from 'better-auth/api'
// A cycle with auth.ts, which is safe: neither module calls the other while loading.
import { personalAccount } from './auth.ts'
import type { Sql } from './db.ts'
import { generateKey, keyDigest, keyPrefix } from './v1/keys.ts'

/** The one scope a client asks for: reading data with the person's account. */
export const MCP_SCOPE = 'data:read'

/** The access token's claim naming its connection: the id of the key it acts as. */
export const CONNECTION_CLAIM = 'arcosmos_connection'

/** What a connection needs of the client it is for. */
interface OAuthClient {
  clientId: string
  name?: string | null
}

export interface OAuthBindings {
  /**
   * The MCP endpoint's address, as tokens name it in their audience:
   * `https://api.arcosmos.space/mcp`. Without it, /mcp offers no OAuth.
   */
  MCP_URL?: string
}

/** `clientId` as `client_id`, an acronym as one word: `requirePKCE` as `require_pkce`. */
const snakeCase = (name: string) =>
  name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2').toLowerCase()

/**
 * A plugin's tables renamed to the database's style: `oauthClient` as `auth_oauth_client`,
 * every column in snake_case. Better Auth has no casing option, but each plugin takes
 * model and field names.
 */
function snakeSchema<S extends Record<string, { fields: Record<string, unknown> }>>(schema: S) {
  return Object.fromEntries(Object.entries(schema).map(([model, def]) => [model, {
    modelName: `auth_${snakeCase(model)}`,
    fields: Object.fromEntries(Object.keys(def.fields).map((field) => [field, snakeCase(field)])),
  }])) as { [M in keyof S]: { modelName: string; fields: Record<string, string> } }
}

/**
 * Fetches a client's metadata document, or a resource it names (its JWKS). The plugin asks
 * the transport to refuse private and special-use addresses, pin the address it resolved,
 * and never follow a redirect. A Worker can't reach a private network at all (Cloudflare
 * routes its fetches to the public internet), so what's left is refusing redirects and
 * bounding the wait.
 */
function fetchClientMetadataResource(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, redirect: 'manual', signal: AbortSignal.timeout(5000) })
}

/** Replaced by tests, which can't reach a client's real metadata document. */
export const clientMetadata = { fetch: fetchClientMetadataResource }

/** How far apart the clocks that date a consent and its first token may be. */
const CLOCKS_AGREE = '1 second'

const revoked = () => new APIError('BAD_REQUEST', {
  error: 'invalid_grant',
  error_description: 'This connection was revoked. Connect Arcosmos again.',
})

/**
 * How the provider stores a refresh token or a code: its SHA-256 in base64url. It's the
 * provider's own default, given to it from here so refreshedConnection finds the same row.
 */
export async function storedToken(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  return btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// Revoking a connection (revokeKey in v1/api-keys.ts) also deletes the person's consent, the
// app's refresh tokens and its codes. The provider reads a code or a refresh token, asks here
// for the connection, then writes the new refresh token, each a statement of its own. So a
// revocation can come between any two, and it has to win
// (formal/models/connection.tla.ts, test/unit/oauth-revoke.test.ts):
//
// - A code exchange makes a connection only while the person's consent stands, holding the
//   account's row, which revoking takes first too. One goes wholly before the other.
// - A refresh token written just after its connection was revoked stays in the table. It is
//   older than any consent the person gives later, so it never works again.
//   The provider dates both to the second, by a Worker's clock, and a token can follow its
//   consent at once. So one dated a second earlier still counts (CLOCKS_AGREE).

/**
 * The connection a code exchange's tokens act as, for this person: found, or made the first
 * time. Refused once the person has revoked the app since allowing it.
 */
async function connectionForCode(sql: Sql, user: { id: string; name: string; email: string }, client: OAuthClient): Promise<string> {
  // Made here if the person has never needed it before (auth.ts makes it at first sign-in).
  const account = await personalAccount(sql, user)
  const secret = generateKey()
  const digest = await keyDigest(secret)
  const name = (client.name?.trim() || client.clientId).slice(0, 100)
  return sql.begin(async (tx) => {
    // Each statement after this sees what a revocation it waited for has done.
    const [held] = await tx`select 1 from accounts where id = ${account.id} for no key update`
    const [allowed] = await tx`
      select 1 from auth_oauth_consent where client_id = ${client.clientId} and user_id = ${user.id} limit 1`
    if (!held || !allowed) throw revoked()
    const [found] = await tx<{ id: string }[]>`
      select id from api_keys
      where account_id = ${account.id} and oauth_client_id = ${client.clientId} and revoked_at is null`
    if (found) return found.id
    const [made] = await tx<{ id: string }[]>`
      insert into api_keys (account_id, name, prefix, secret_sha256, oauth_client_id)
      values (${account.id}, ${name}, ${keyPrefix(secret)}, ${digest}, ${client.clientId})
      returning id`
    return made!.id
  })
}

/**
 * The connection a refresh's tokens act as. A refresh never makes one, so revoking a
 * connection ends the client's access until the person allows it again, and a refresh token
 * from before then doesn't count as the new connection's.
 */
async function refreshedConnection(sql: Sql, user: { id: string }, client: OAuthClient, refreshToken: string): Promise<string> {
  const [found] = await sql<{ id: string }[]>`
    select k.id from api_keys k
    join accounts a on a.id = k.account_id and a.personal_user_id = ${user.id}
    join auth_oauth_consent c on c.client_id = k.oauth_client_id and c.user_id = a.personal_user_id
    join auth_oauth_refresh_token t on t.client_id = c.client_id and t.user_id = c.user_id
      and t.created_at >= c.created_at - ${CLOCKS_AGREE}::interval
    where k.oauth_client_id = ${client.clientId} and k.revoked_at is null
      and t.token = ${await storedToken(refreshToken)}
    limit 1`
  if (!found) throw revoked()
  return found.id
}

/** Whether this Worker serves OAuth for /mcp. */
export function oauthConfigured(env: OAuthBindings): env is OAuthBindings & { MCP_URL: string } {
  return Boolean(env.MCP_URL)
}

/**
 * The OAuth provider's endpoints that no client or page here uses, switched off (Better
 * Auth's `disabledPaths`): managing clients, consents and keys, and OpenID Connect's. Those
 * with path parameters (the resource endpoints) are server-only already.
 */
export const OAUTH_DISABLED_PATHS = [
  '/oauth2/create-client', '/oauth2/get-client', '/oauth2/get-clients', '/oauth2/update-client',
  '/oauth2/delete-client', '/oauth2/client/rotate-keys', '/oauth2/client/rotate-secret',
  '/admin/oauth2/create-client', '/admin/oauth2/update-client', '/admin/oauth2/resources',
  '/oauth2/get-consent', '/oauth2/get-consents', '/oauth2/update-consent', '/oauth2/delete-consent',
  '/oauth2/public-client-prelogin', '/oauth2/continue',
  '/oauth2/userinfo', '/oauth2/end-session', '/oauth2/end-session/confirm',
]

/**
 * The plugins that make Better Auth the authorization server, for the instance that answers
 * /auth/* and checks tokens at /mcp. `sql` is that request's connection.
 */
export function oauthPlugins(env: OAuthBindings & { MCP_URL: string }, sql: Sql) {
  const schemas = tableNames()
  return [
    // The site's own sessions never become JWTs: only access tokens are signed.
    jwt({ disableSettingJwtHeader: true, schema: schemas.jwt }),
    mcp({
      resource: env.MCP_URL,
      schema: schemas.provider,
      // The site's pages: sign-in, and the page that asks the person to allow the client.
      // These two addresses only pass the signed request on to /sign-in and /connect as one
      // parameter (the site's routes/oauth/), which its router keeps exactly as sent.
      loginPage: '/oauth/sign-in',
      consentPage: '/oauth/consent',
      scopes: [MCP_SCOPE, 'offline_access'],
      // OAuth 2.1, no OpenID Connect: a client needs an access token, not the person's identity.
      grantTypes: ['authorization_code', 'refresh_token'],
      accessTokenExpiresIn: 3600,
      storeTokens: { hash: storedToken },
      // Clients that don't publish a metadata document (cimd, below) register themselves, as
      // most MCP clients still do (RFC 7591). Registering grants nothing: the person still
      // signs in and allows the client, on a page that shows where it will send them back.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      // A desktop client (VS Code, Claude Code) redirects to a loopback address or its own
      // scheme, which makes it a native app (RFC 8252); a web app redirects over https.
      clientRegistrationDefaultApplicationType: 'infer',
      // Nobody manages clients or resources through the API: its endpoints for that would
      // otherwise let any signed-in person create and edit them (OAUTH_DISABLED_PATHS too).
      clientPrivileges: () => false,
      resourcePrivileges: () => false,
      extensions: [{
        claims: {
          accessToken: async ({ ctx, user, client, grantType }) => {
            if (!user) return {}
            const id = grantType === 'authorization_code'
              ? await connectionForCode(sql, user, client)
              : await refreshedConnection(sql, user, client, String(ctx.body?.refresh_token ?? ''))
            return { [CONNECTION_CLAIM]: id }
          },
        },
      }],
    }),
    cimd({
      fetchClientMetadataResource: (input, init) => clientMetadata.fetch(input, init),
      metadataProfile: 'mcp-2026-07-28',
    }),
  ]
}

let names: { jwt: ReturnType<typeof jwtTables>; provider: ReturnType<typeof providerTables> } | undefined

const jwtTables = () => snakeSchema(jwt().schema)
const providerTables = () =>
  snakeSchema(mcp({ resource: 'https://schema.invalid/mcp', loginPage: '/', consentPage: '/' }).schema)

/**
 * The plugins' tables, named as the rest of the database's. Neither plugin exports its
 * schema, so it is read once from a plugin built only for that.
 */
function tableNames() {
  names ??= { jwt: jwtTables(), provider: providerTables() }
  return names
}
