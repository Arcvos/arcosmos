// Open enums: values in a response that may gain members within v1, as the compatibility
// policy in the OpenAPI description promises (index.ts). The schema says which they are, so
// a client generated from the document accepts a value added after it was generated.
//
// A field is open when its set reflects the catalogs or the API's methods, which grow: a
// derived value's method, a canonical type, how a name matched. A field stays a plain z.enum
// when its set is fixed by its meaning (a limit is upper or lower), or when it echoes a
// request parameter, since a client only ever gets back what it sent. Request parameters
// are always plain z.enum: the API refuses what they don't list, and accepting more later
// breaks nothing. The OpenAPI contract test lists every closed enum in a response, so a
// new one is a decision, not an accident.
import { z } from '@hono/zod-openapi'

/** The marker openEnum leaves on a schema, which openEnums replaces. Never served. */
const OPEN = 'x-arcosmos-open-enum'

/**
 * A response enum that may gain values within v1. Its TypeScript type is still the listed
 * values, for the API's own code and the frontend, which deploy with it.
 */
export function openEnum<const T extends readonly [string, ...string[]]>(values: T) {
  return z.enum(values).openapi({ [OPEN]: true })
}

/** What an open enum's listed values are written beside: any other string. */
export const OTHER_VALUE = {
  type: 'string',
  description: 'A value added after this list was written. More may be added within v1: handle one you don\'t know.',
} as const

/**
 * Rewrites each open enum in the generated document as one of its listed values or any
 * other string (`anyOf`), keeping its description. A nullable one keeps null as a third
 * choice. Mutates and returns the document.
 */
export function openEnums<T extends object>(document: T): T {
  ;(function walk(node: unknown) {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    const schema = node as Record<string, unknown>
    if (schema[OPEN] === true) {
      const values = (schema.enum as unknown[]).filter((v) => v !== null)
      const nullable = (schema.enum as unknown[]).includes(null)
      delete schema[OPEN]
      delete schema.enum
      delete schema.type
      schema.anyOf = [{ type: 'string', enum: values }, OTHER_VALUE, ...(nullable ? [{ type: 'null' }] : [])]
    }
    Object.values(schema).forEach(walk)
  })(document)
  return document
}
