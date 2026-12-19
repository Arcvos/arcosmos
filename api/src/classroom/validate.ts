// Checks a request's body and path against the classroom's schemas, failing in the API's
// error shape. The body's type reaches the website over RPC.
import { z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { validator } from 'hono/validator'
import { ApiError } from '../v1/envelope.ts'
import type { V1Env } from '../v1/router.ts'

function parse<T extends z.ZodType>(schema: T, value: unknown, target: string): z.output<T> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const issues = result.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }))
  throw new ApiError(400, 'invalid_request', issues.map((i) => i.message).join(' '), { target, issues })
}

export const body = <T extends z.ZodType>(schema: T) =>
  validator('json', (value: unknown) => parse(schema, value, 'body'))

export function pathParam<T extends z.ZodType>(c: Context<V1Env>, name: string, schema: T): z.output<T> {
  return parse(schema, c.req.param(name), 'path')
}
