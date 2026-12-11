// The MCP endpoint, `/mcp`: the public API's data as tools a model can call, for MCP clients
// such as Claude Code, Claude Desktop and other agents. It speaks MCP's Streamable HTTP
// transport through the official SDK (@modelcontextprotocol/server), statelessly: each POST
// is answered on its own, by a server built for it, so nothing is kept between requests and
// no Durable Object is needed. Clients of the 2025 revisions are served the same way.
//
// A client sends an API key as it would to the API, `Authorization: Bearer <key>`. This
// endpoint checks only that one is there and well formed. Each tool call is a request to the
// API's own routes with that header (call.ts), which checks the key, applies its rate limit
// and quota, and counts the call like any other: a tool call costs what its route costs.
// An unknown or revoked key is therefore refused at the first tool call, as a tool error.
//
// Where OAuth is configured (MCP_URL, oauth.ts), a client may instead sign in and present an
// access token, a JWT. The token is checked here (withAccessToken in auth.ts), and its tools'
// requests act as the connection's key (actAs in keys.ts), without the token.
import { createMcpHandler, McpServer, originValidationResponse, type McpRequestContext } from '@modelcontextprotocol/server'
import { mcpChallenge, withAccessToken, type AuthBindings } from '../auth.ts'
import { oauthConfigured, MCP_SCOPE } from '../oauth.ts'
import type { DatabaseBindings } from '../db.ts'
import { ApiError } from '../v1/envelope.ts'
import { API_KEYS_PAGE, presentedKey } from '../v1/keys.ts'
import { Api, callerHeaders, type AppFetch } from './call.ts'
import { registerTools } from './tools.ts'

export const MCP_PATH = '/mcp'

/**
 * Browser origins allowed to call the endpoint: none so far. A request that carries an
 * Origin header is a browser's, and is refused (403), which also guards against DNS
 * rebinding as MCP's transport asks. Server-side clients send no Origin.
 */
const ALLOWED_ORIGINS: string[] = []

/** Larger than any tool's arguments: 100 names of 1,000 characters each, or 100 positions. */
const MAX_BODY_BYTES = 256 * 1024

/** What a model is told about the server as a whole, once, when it connects. */
export const INSTRUCTIONS = [
  'Arcosmos serves astronomical data from SIMBAD, the NASA Exoplanet Archive, Gaia DR3 and DR4, Hipparcos, '
  + 'the CNS5 and GCNS nearby-star catalogs, the JMMC diameter catalogs and others, as one API: objects found by '
  + 'name, designation or id, star systems and their planets, exoplanet and nearby-star searches, 3D and sky '
  + 'searches, and cross-matching.',
  'Start from a name: get_object for one object, resolve_names for several, get_system for a star and its '
  + 'planets. Object ids are stable: reuse them in later calls.',
  'Values are as their catalogs publish them, never rounded, each with its unit, catalog and paper. An '
  + 'uncertainty that is a number is one sigma; {plus, minus} are the upper and lower errors; {p16, p84} the '
  + '16th and 84th percentiles; {major, minor, angle_deg} an error ellipse. `limit` marks an upper or lower '
  + 'limit. Values under `derived` are computed by Arcosmos, with their method and inputs. Quantities ending in '
  + '`_estimated` are Gaia DR4 model estimates. Catalogs can disagree: say which one a value comes from.',
  'Positions are ICRS, in degrees, at the epoch given. Physical parameters are a number and a unit, such as '
  + '"10 ly", "1.5 R_earth" or "30 arcsec".',
  'Every answer lists the catalogs it drew on, with their license and citation: credit them when you use their '
  + 'values. Each object has a page at https://arcosmos.space/objects/<id>.',
].join('\n\n')

/**
 * How the server names itself to clients. Its listing in the MCP Registry (api/server.json)
 * gives the same version: raise both when the tools change, then publish the listing again.
 */
export const SERVER_INFO = { name: 'arcosmos', title: 'Arcosmos', version: '1.0.0', websiteUrl: 'https://arcosmos.space' }

/** The server for one request, its tools reaching the API with the caller's key. */
export function mcpServer(api: (tool: string) => Api): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS })
  registerTools(server, api)
  return server
}

/** What each request hands its server: how its tools reach the API (AuthInfo's `extra`). */
interface Caller {
  fetch: AppFetch
  origin: string
  /** The headers its tools' requests send (callerHeaders in call.ts). */
  headers: Record<string, string>
  /** For a client that signed in, its connection's key id, which its tools act as. */
  connection?: string
}

/** The server for a request, from the key and caller serveMcp passed it. */
function serverFor(ctx: McpRequestContext): McpServer {
  const caller = ctx.authInfo?.extra as Caller | undefined
  if (!ctx.authInfo?.token || !caller || (!caller.headers.authorization && caller.connection === undefined)) {
    throw new Error('mcp: a request reached the server without its key')
  }
  return mcpServer((tool) => new Api(caller.fetch, caller.origin, caller.headers, tool, caller.connection))
}

/**
 * The handler, one per isolate: it keeps nothing between requests. Built once because the
 * SDK warns on each build that JSON responses drop progress notifications (no tool sends
 * any), and a warning per request would be a billed log line per request. Its diagnostics
 * (debug and warn) are dropped altogether.
 */
const handler = createMcpHandler(serverFor, {
  responseMode: 'json',
  maxRequestBodySize: MAX_BODY_BYTES,
  logger: {},
})

/** A refusal of the key, as the API words it, naming the scheme to authenticate with. */
function unauthorized(err: ApiError, env: McpBindings): Response {
  return Response.json(err.body(), { status: 401, headers: { 'WWW-Authenticate': mcpChallenge(env) } })
}

/** What /mcp reads from the Worker's bindings: sign-in's, for clients that sign in. */
export type McpBindings = AuthBindings & DatabaseBindings

/** A JSON Web Token: three base64url parts. Keys (`arc_…`) never have a dot. */
const JWT_SHAPE = /^[\w-]+\.[\w-]+\.[\w-]+$/

/** The bearer credential of an Authorization header, whatever it is; null without one. */
function bearerOf(request: Request): string | null {
  return /^Bearer +(\S+) *$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? null
}

/**
 * Answers a request to /mcp.
 *
 * @param fetch The Worker's own app, to call the API's routes with.
 */
export async function serveMcp(
  request: Request,
  fetch: AppFetch,
  env: McpBindings,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response> {
  const rejected = originValidationResponse(request, ALLOWED_ORIGINS)
  if (rejected) return rejected
  const origin = new URL(request.url).origin

  // A bearer shaped like a JWT is an access token, where OAuth is offered. Anything else is
  // read as a key, so a malformed one is refused as the API refuses it.
  const bearer = bearerOf(request)
  if (bearer !== null && JWT_SHAPE.test(bearer) && oauthConfigured(env)) {
    return withAccessToken(request, env, ctx, (connection) => {
      const { authorization: _, ...headers } = callerHeaders(request)
      const caller: Caller = { fetch, origin, headers, connection }
      return handler.fetch(request, {
        authInfo: { token: connection, clientId: 'arcosmos-oauth', scopes: [MCP_SCOPE], extra: { ...caller } },
      })
    })
  }

  let key: string | null
  try {
    key = presentedKey(request.headers.get('authorization') ?? undefined)
  } catch (err) {
    if (err instanceof ApiError) return unauthorized(err, env)
    throw err
  }
  if (key === null) {
    return unauthorized(new ApiError(401, 'api_key_required',
      `The Arcosmos MCP server needs an API key, sent as \`Authorization: Bearer <key>\`. Create one at ${API_KEYS_PAGE}.`), env)
  }

  const caller: Caller = { fetch, origin, headers: callerHeaders(request) }
  return handler.fetch(request, { authInfo: { token: key, clientId: 'arcosmos-api-key', scopes: [], extra: { ...caller } } })
}
