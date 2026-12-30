// How the MCP tools reach the API: each tool's call is a request to the public routes,
// handled in this Worker without leaving it, with the caller's own Authorization header.
// So a tool call is authenticated, rate limited, counted toward the caller's quota, cached
// and recorded exactly as the same request sent directly would be. The only difference is
// the requests dataset's `via` column (blob7), which names the tool (markVia in usage.ts).
//
// A first-party client's X-Arcosmos-Visitor and X-Arcosmos-App go along with the key
// (FORWARDED_HEADERS), so its tool calls are limited per visitor and labelled by app, as
// its direct calls are. The routes ignore them from any other key, as they would sent
// directly. The load test relies on this (scripts/load-test.mjs, its `mcp` mix).
import { APP_HEADER, VISITOR_HEADER } from '../v1/first-party.ts'
import { V1_BASE } from '../v1/index.ts'
import { actAs } from '../v1/keys.ts'
import { markVia } from '../v1/usage.ts'

/**
 * The headers of an MCP request that its tools' requests carry too, besides Authorization. The
 * caller's address is among them, so keys that don't work are counted against it here too
 * (key-guard.ts).
 */
export const FORWARDED_HEADERS = [VISITOR_HEADER, APP_HEADER, 'cf-connecting-ip']

/** The headers a tool's requests send: the caller's Authorization, and those of FORWARDED_HEADERS it sent. */
export function callerHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const name of ['authorization', ...FORWARDED_HEADERS]) {
    const value = request.headers.get(name)
    if (value !== null) headers[name] = value
  }
  return headers
}

/** The Worker's own app, called with a request: `app.fetch` with this request's env and context. */
export type AppFetch = (request: Request) => Promise<Response>

/** An error as the API writes one. */
export interface ApiError {
  code: string
  message: string
  details?: unknown
}

export type ApiAnswer<T> =
  | { ok: true; body: T }
  | { ok: false; status: number; error: ApiError; retryAfter?: string }

type QueryValue = string | number | boolean | null | undefined

/** The API, as one tool call sees it. */
export class Api {
  private readonly fetch: AppFetch
  /** The origin the MCP request came to, so the inner requests share the response cache's keys. */
  private readonly origin: string
  /** The caller's Authorization header, and those of FORWARDED_HEADERS it sent (callerHeaders). */
  private readonly headers: Record<string, string>
  /** The tool, for the requests dataset. */
  private readonly tool: string
  /**
   * For an OAuth client, the id of the connection's key, which its requests act as (actAs):
   * the client's token isn't a key, and isn't passed on. Undefined for a caller with a key.
   */
  private readonly connection?: string

  constructor(fetch: AppFetch, origin: string, headers: Record<string, string>, tool: string, connection?: string) {
    this.fetch = fetch
    this.origin = origin
    this.headers = headers
    this.tool = tool
    this.connection = connection
  }

  /** GETs a route under /api/v1; `path` is already encoded, and empty query values are left out. */
  get<T>(path: string, query: Record<string, QueryValue> = {}): Promise<ApiAnswer<T>> {
    const url = new URL(V1_BASE + path, this.origin)
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(name, String(value))
    }
    return this.send<T>(new Request(url, { headers: this.headers }))
  }

  /** POSTs JSON to a route under /api/v1. */
  post<T>(path: string, body: unknown): Promise<ApiAnswer<T>> {
    return this.send<T>(new Request(new URL(V1_BASE + path, this.origin), {
      method: 'POST',
      headers: { ...this.headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }))
  }

  private async send<T>(request: Request): Promise<ApiAnswer<T>> {
    markVia(request, `mcp:${this.tool}`)
    if (this.connection !== undefined) actAs(request, this.connection)
    let response: Response
    try {
      response = await this.fetch(request)
    } catch (err) {
      console.error('mcp: the API call failed', err)
      return { ok: false, status: 500, error: { code: 'internal_error', message: 'The API could not answer. Try again.' } }
    }
    const text = await response.text()
    let body: unknown = null
    try {
      body = JSON.parse(text)
    } catch {
      // Not JSON: only an error from outside the API's own handlers, kept as text below.
    }
    if (response.ok) return { ok: true, body: body as T }
    const error = (body as { error?: ApiError } | null)?.error
      ?? { code: `http_${response.status}`, message: text.slice(0, 500) || response.statusText }
    return { ok: false, status: response.status, error, retryAfter: response.headers.get('retry-after') ?? undefined }
  }
}

/** A path segment: a name or id as the route takes it. */
export function segment(value: string): string {
  return encodeURIComponent(value)
}
