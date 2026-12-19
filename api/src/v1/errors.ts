// How a request that failed is answered, in the API's error shape (envelope.ts). Shared by
// /api/v1 (index.ts) and /classroom (../classroom/index.ts).
import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { databaseUnavailable } from '../db.ts'
import { ApiError } from './envelope.ts'
import type { V1Env } from './router.ts'

export function answerError(err: Error, c: Context<V1Env>): Response {
  // A 401 names the scheme a client should authenticate with (RFC 9110). A missing
  // session isn't the key's fault, and has no scheme to name.
  if (err instanceof ApiError && err.status === 401 && err.code !== 'sign_in_required') {
    c.header('WWW-Authenticate', 'Bearer')
  }
  if (err instanceof ApiError) {
    for (const [name, value] of Object.entries(err.headers ?? {})) c.header(name, value)
    return c.json(err.body(), err.status)
  }
  // Hono's validators throw these for a body they can't read: 400 for malformed JSON,
  // 415 for a body that isn't JSON at all.
  if (err instanceof HTTPException && err.status === 415) {
    return c.json({ error: { code: 'unsupported_media_type', message: 'Send the body as JSON, with Content-Type: application/json.' } }, 415)
  }
  if (err instanceof HTTPException && err.status >= 400 && err.status < 500) {
    const message = err.message || 'The request body could not be read.'
    return c.json({ error: { code: 'invalid_request', message, details: { target: 'body', issues: [{ path: '', message }] } } }, 400)
  }
  if (databaseUnavailable(err)) {
    console.error(err)
    return c.json({ error: { code: 'unavailable', message: 'The database cannot be reached. Try again shortly.' } }, 503)
  }
  console.error(err)
  return c.json({ error: { code: 'internal_error', message: 'The request failed on our side.' } }, 500)
}
