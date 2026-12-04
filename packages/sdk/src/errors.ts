// The errors the client throws: the API's own (ArcosmosError, with its code and details), and
// a request that got no answer (ConnectionError).
import type { ErrorDetails } from './api.ts'

/** Every error code the API documents. Within v1 it may add more: handle a code you don't know. */
export type ErrorCode = keyof ErrorDetails

/** An error code: one the API documents, or one added after this SDK was built. */
export type AnyErrorCode = ErrorCode | (string & {})

/** The details an error code carries. */
export type DetailsOf<C extends string> = C extends ErrorCode ? ErrorDetails[C] : unknown

/**
 * An answer the API gave instead of data: `{ error: { code, message, details } }` and its HTTP
 * status. A name several objects share is a 300 `ambiguous_identifier`, with the candidates in
 * `details`; an unknown name is a 404 `not_found`, with suggestions. Narrow it with `is`:
 *
 * ```ts
 * if (e instanceof ArcosmosError && e.is('ambiguous_identifier')) e.details.candidates
 * ```
 */
export class ArcosmosError<C extends AnyErrorCode = AnyErrorCode> extends Error {
  override readonly name = 'ArcosmosError'
  /** The HTTP status. */
  readonly status: number
  /** The API's error code, such as `not_found`; `http_<status>` when the answer wasn't the API's. */
  readonly code: C
  /** What the code says it carries, such as `candidates` for `ambiguous_identifier`. */
  readonly details: DetailsOf<C>
  /** Seconds to wait before trying again, from Retry-After; null when not given. */
  readonly retryAfter: number | null

  constructor(status: number, code: C, message: string, details: DetailsOf<C>, retryAfter: number | null = null) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
    this.retryAfter = retryAfter
  }

  /** Whether this is the error with that code, narrowing its details. */
  is<K extends ErrorCode>(code: K): this is ArcosmosError<K> {
    return (this.code as string) === code
  }
}

/** A request that got no answer: the network failed, or it ran past its timeout. */
export class ConnectionError extends Error {
  override readonly name = 'ConnectionError'
  /** Whether it was abandoned at its timeout, rather than failing. */
  readonly timedOut: boolean

  constructor(message: string, options: { cause?: unknown; timedOut?: boolean } = {}) {
    super(message, { cause: options.cause })
    this.timedOut = options.timedOut ?? false
  }
}
