// How the MCP tools reach the API: each tool's call is a request to the public routes,
// handled in this Worker without leaving it, with the caller's own Authorization header.
// So a tool call is authenticated, rate limited, counted toward the caller's quota, cached
// and recorded exactly as the same request sent directly would be. The only difference is
// the requests dataset's `via` column (blob7), which names the tool (markVia in usage.ts).
import { V1_BASE } from '../v1/index.ts'
import { markVia } from '../v1/usage.ts'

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
  constructor(
    private readonly fetch: AppFetch,
    /** The origin the MCP request came to, so the inner requests share the response cache's keys. */
    private readonly origin: string,
    private readonly authorization: string,
    /** The tool, for the requests dataset. */
    private readonly tool: string,
  ) {}

  /** GETs a route under /api/v1; `path` is already encoded, and empty query values are left out. */
  get<T>(path: string, query: Record<string, QueryValue> = {}): Promise<ApiAnswer<T>> {
    const url = new URL(V1_BASE + path, this.origin)
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(name, String(value))
    }
    return this.send<T>(new Request(url, { headers: { authorization: this.authorization } }))
  }

  /** POSTs JSON to a route under /api/v1. */
  post<T>(path: string, body: unknown): Promise<ApiAnswer<T>> {
    return this.send<T>(new Request(new URL(V1_BASE + path, this.origin), {
      method: 'POST',
      headers: { authorization: this.authorization, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }))
  }

  private async send<T>(request: Request): Promise<ApiAnswer<T>> {
    markVia(request, `mcp:${this.tool}`)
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
