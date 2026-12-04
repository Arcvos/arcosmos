// A fetch that records each request and answers from a list, in order.
import { Arcosmos, type ArcosmosError, type ClientOptions } from '../src/index.ts'

export interface Sent {
  url: string
  method: string
  headers: Record<string, string>
  body: string | undefined
}

/** An answer: a JSON body and its status, or a function of the request (to hang, or throw). */
export type Reply =
  | { status?: number; json?: unknown; text?: string; headers?: Record<string, string> }
  | ((request: Sent, signal: AbortSignal | undefined) => Promise<Response>)

export const TEST_KEY = `arc_${'a'.repeat(32)}`

export function fakeFetch(replies: Reply[]) {
  const sent: Sent[] = []
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const request: Sent = {
      url: String(input),
      method: init.method ?? 'GET',
      headers: Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)])),
      body: init.body === undefined || init.body === null ? undefined : String(init.body),
    }
    sent.push(request)
    const reply = replies.shift()
    if (!reply) throw new Error(`No reply left for ${request.method} ${request.url}`)
    if (typeof reply === 'function') return reply(request, init.signal ?? undefined)
    const body = reply.text ?? (reply.json === undefined ? '' : JSON.stringify(reply.json))
    return new Response(body, {
      status: reply.status ?? 200,
      headers: { 'content-type': reply.text === undefined ? 'application/json' : 'text/plain', ...reply.headers },
    })
  }
  return { fetch: fetch as typeof globalThis.fetch, sent }
}

/** A client on a fake fetch, with no retries' waiting unless asked for. */
export function fakeClient(replies: Reply[], options: ClientOptions = {}) {
  const { fetch, sent } = fakeFetch(replies)
  const astro = new Arcosmos({ apiKey: TEST_KEY, baseUrl: 'https://api.test/api/v1', fetch, ...options })
  return { astro, sent }
}

/** A page of a list, as the API sends one. */
export function page<T>(data: T[], nextCursor: string | null) {
  return { data, metadata: { page: { limit: data.length, total: null, next_cursor: nextCursor } } }
}

/** The API's error envelope. */
export function error(code: string, message: string, details?: unknown) {
  return { error: details === undefined ? { code, message } : { code, message, details } }
}

/** The error a request rejects with; fails when it resolves. */
export async function rejection<E = ArcosmosError>(request: PromiseLike<unknown>): Promise<E> {
  try {
    await request
  } catch (e) {
    return e as E
  }
  throw new Error('Expected the request to fail')
}
