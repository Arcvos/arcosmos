// The request core: one method, `request`, for every operation the API documents, by its
// operationId. It builds the URL from the path and query, sends the key, retries what can be
// retried, and turns the API's error envelope into an ArcosmosError.
import { Quantity } from '@arcosmos/astronomy'
import { OPERATIONS, type Operations } from './api.ts'
import { ArcosmosError, type AnyErrorCode, ConnectionError, type DetailsOf } from './errors.ts'

/** The API's production address, with its version. */
export const DEFAULT_BASE_URL = 'https://api.arcosmos.space/api/v1'

/** Every operation the API documents, by its operationId. */
export type OperationId = keyof Operations

/** What an operation takes: its path parameters, query and body, where it has them. */
export type Input<O extends OperationId> =
  & ({} extends Operations[O]['path'] ? { path?: undefined } : { path: Operations[O]['path'] })
  & ({} extends Operations[O]['query'] ? { query?: Operations[O]['query'] } : { query: Operations[O]['query'] })
  & ([Operations[O]['body']] extends [never] ? { body?: undefined } : { body: Operations[O]['body'] })

/** What an operation answers with: its JSON body, or the Response itself for an Arrow stream. */
export type Output<O extends OperationId> = (typeof OPERATIONS)[O]['response'] extends 'arrow' ? Response
  : Operations[O]['response']

export interface ClientOptions {
  /**
   * The API key, `arc_` and 32 characters. Default: the ARCOSMOS_API_KEY environment variable,
   * where there is one (Node, Deno, Bun). Never put a key in code a browser downloads.
   */
  apiKey?: string
  /** The API's address with its version. Default: https://api.arcosmos.space/api/v1. */
  baseUrl?: string
  /** The fetch to send requests with. Default: the global fetch. */
  fetch?: typeof fetch
  /** How many times to retry a request the API couldn't answer for now. Default 2. */
  maxRetries?: number
  /** Milliseconds to wait for each attempt before giving up. Default 60,000. */
  timeout?: number
}

/** Options for one request, overriding the client's. */
export interface RequestOptions {
  /** Abandons the request, with the signal's reason. */
  signal?: AbortSignal
  timeout?: number
  maxRetries?: number
}

/** The month's quota, as the last counted response gave it. */
export interface Quota {
  /** Requests the plan allows each calendar month (UTC). */
  limit: number
  /** Requests left this month, after that response. Approximate while others are in flight. */
  remaining: number
  /** When the month ends and the count starts again. */
  resetsAt: Date
}

/** The longest Retry-After the client waits for itself, in seconds. Longer, the error is thrown. */
const MAX_RETRY_AFTER_S = 60
/** The first backoff after a failed attempt, in milliseconds; each retry doubles it. */
const BACKOFF_MS = 500
/** Statuses that say the API couldn't answer for now, so the same request may succeed later. */
const TRANSIENT = new Set([502, 503, 504])

function environmentKey(): string | undefined {
  const process = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return process?.env?.ARCOSMOS_API_KEY
}

/** A number as plain decimal text, never in exponent form, which the API's patterns refuse. */
export function decimal(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError(`A query value must be a finite number, not ${value}`)
  const text = String(value)
  if (!/e/i.test(text)) return text
  return value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 100 })
}

/** One query value as text. A quantity is written in a unit the parameter takes. */
function queryValue(name: string, value: unknown, units: readonly string[] | undefined): string {
  if (value === true) return 'true'
  if (typeof value === 'number') return decimal(value)
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map((v) => queryValue(name, v, units)).join(',')
  if (value instanceof Quantity) {
    if (!units) throw new TypeError(`${name} takes no quantity`)
    if (value.uncertainty || value.limit) {
      throw new TypeError(`${name} is a bound, not a measurement: give it a quantity without an uncertainty or limit`)
    }
    const unit = value.unit.toString()
    const sent = units.includes(unit) ? value : value.to(units[0]!)
    return `${decimal(sent.value)} ${units.includes(unit) ? unit : units[0]}`
  }
  throw new TypeError(`${name} can't be sent as ${typeof value}`)
}

/** The URL of an operation: its path with the parameters filled in, then the query. */
export function urlOf<O extends OperationId>(baseUrl: string, op: O, input: Input<O>): string {
  const spec = OPERATIONS[op]
  const pathParams = (input.path ?? {}) as Record<string, string>
  const path = spec.path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = pathParams[name]
    if (typeof value !== 'string' || value === '') throw new TypeError(`${op} needs ${name}`)
    return encodeURIComponent(value)
  })
  // Spaces as %20, not URLSearchParams' +: `radius=10%20ly`, as the API's own examples write it.
  const params: string[] = []
  const known = spec.query as Record<string, { units?: readonly string[] }>
  for (const [name, value] of Object.entries((input.query ?? {}) as Record<string, unknown>)) {
    if (value === undefined || value === null) continue
    const param = known[name]
    if (!param) throw new TypeError(`${op} takes no query parameter ${name}`)
    params.push(`${name}=${encodeURIComponent(queryValue(name, value, param.units))}`)
  }
  return `${baseUrl.replace(/\/+$/, '')}${path}${params.length ? `?${params.join('&')}` : ''}`
}

/** Seconds from a Retry-After header: a number of seconds or an HTTP date. */
function retryAfterOf(response: Response): number | null {
  const header = response.headers.get('retry-after')
  if (header === null) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds)
  const date = Date.parse(header)
  return Number.isNaN(date) ? null : Math.max(0, (date - Date.now()) / 1000)
}

async function errorOf(response: Response): Promise<ArcosmosError> {
  const retryAfter = retryAfterOf(response)
  const text = await response.text().catch(() => '')
  try {
    const body = JSON.parse(text) as { error?: { code?: unknown; message?: unknown; details?: unknown } }
    const e = body.error
    if (e && typeof e.code === 'string' && typeof e.message === 'string') {
      return new ArcosmosError(response.status, e.code as AnyErrorCode, e.message, e.details as DetailsOf<string>, retryAfter)
    }
  } catch {
    // Not the API's envelope: a proxy's or the platform's answer.
  }
  const message = text.trim().slice(0, 200) || response.statusText || `HTTP ${response.status}`
  return new ArcosmosError(response.status, `http_${response.status}`, message, undefined, retryAfter)
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    const abort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

/** The wait before retry `attempt` (from 0): exponential, with jitter so clients spread out. */
function backoff(attempt: number): number {
  return BACKOFF_MS * 2 ** attempt * (0.75 + Math.random() / 2)
}

/**
 * The part of the client that sends requests. `Arcosmos` adds the API's resources over it.
 * `request` reaches any operation by its operationId, typed from the API's OpenAPI document.
 */
export class Client {
  readonly baseUrl: string
  readonly #apiKey: string
  readonly #fetch: typeof fetch
  readonly #maxRetries: number
  readonly #timeout: number
  #quota: Quota | null = null

  constructor(options: ClientOptions = {}) {
    const apiKey = options.apiKey ?? environmentKey()
    if (!apiKey) {
      throw new TypeError('An API key is needed: pass apiKey, or set ARCOSMOS_API_KEY. Get one at https://arcosmos.space/api-keys')
    }
    this.#apiKey = apiKey
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
    this.#fetch = options.fetch ?? ((...args) => globalThis.fetch(...args))
    this.#maxRetries = options.maxRetries ?? 2
    this.#timeout = options.timeout ?? 60_000
  }

  /** The month's quota from the last response that carried it; null before one has. */
  get quota(): Quota | null {
    return this.#quota
  }

  /**
   * Sends one operation and returns its answer: `request('getObject', { path: { identifier:
   * 'Vega' } })`. Throws an ArcosmosError when the API answers with an error, and a
   * ConnectionError when it doesn't answer at all.
   */
  async request<O extends OperationId>(op: O, input: Input<O>, options: RequestOptions = {}): Promise<Output<O>> {
    const spec = OPERATIONS[op]
    const url = urlOf(this.baseUrl, op, input)
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: spec.response === 'arrow' ? 'application/vnd.apache.arrow.stream' : 'application/json',
    }
    let body: string | undefined
    if (input.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(input.body)
    }
    const maxRetries = options.maxRetries ?? this.#maxRetries
    const timeout = options.timeout ?? this.#timeout

    for (let attempt = 0; ; attempt++) {
      let response: Response
      const timer = AbortSignal.timeout(timeout)
      const signal = options.signal ? AbortSignal.any([options.signal, timer]) : timer
      try {
        response = await this.#fetch(url, { method: spec.method, headers, body, signal })
      } catch (cause) {
        if (options.signal?.aborted) throw options.signal.reason
        const timedOut = timer.aborted
        if (attempt < maxRetries) {
          await sleep(backoff(attempt), options.signal)
          continue
        }
        throw new ConnectionError(
          timedOut ? `${spec.method} ${url} got no answer within ${timeout} ms` : `${spec.method} ${url} failed: ${String(cause)}`,
          { cause, timedOut },
        )
      }
      this.#readQuota(response)
      if (response.ok) {
        if (spec.response === 'arrow') return response as Output<O>
        return await response.json() as Output<O>
      }

      const error = await errorOf(response)
      if (attempt < maxRetries) {
        if (error.code === 'rate_limited' && (error.retryAfter ?? 0) <= MAX_RETRY_AFTER_S) {
          await sleep((error.retryAfter ?? backoff(attempt) / 1000) * 1000, options.signal)
          continue
        }
        if (TRANSIENT.has(response.status)) {
          const wait = error.retryAfter !== null && error.retryAfter <= MAX_RETRY_AFTER_S ? error.retryAfter * 1000 : backoff(attempt)
          await sleep(wait, options.signal)
          continue
        }
      }
      throw error
    }
  }

  #readQuota(response: Response): void {
    const limit = response.headers.get('x-quota-limit')
    const remaining = response.headers.get('x-quota-remaining')
    const reset = response.headers.get('x-quota-reset')
    if (limit === null || remaining === null || reset === null) return
    const resetsAt = new Date(reset)
    if (!Number.isFinite(Number(limit)) || !Number.isFinite(Number(remaining)) || Number.isNaN(resetsAt.getTime())) return
    this.#quota = { limit: Number(limit), remaining: Number(remaining), resetsAt }
  }
}
