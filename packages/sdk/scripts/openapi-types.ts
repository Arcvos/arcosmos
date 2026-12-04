// Turns the API's OpenAPI document into the SDK's types (src/api.ts): one type per shared
// schema, one entry per operation, and the table the client builds its requests from.
//
// It covers the part of JSON Schema the API's document uses, which is what @hono/zod-openapi
// writes. Anything else throws, so a new construct gets handled here rather than typed loosely.
// openapi-typescript would need TypeScript 5's compiler API, which TypeScript 7 doesn't have.
import { parseUnit } from '@arcosmos/astronomy'

export interface Schema {
  $ref?: string
  type?: string | string[]
  enum?: unknown[]
  anyOf?: Schema[]
  allOf?: Schema[]
  oneOf?: Schema[]
  properties?: Record<string, Schema>
  required?: string[]
  items?: Schema
  additionalProperties?: Schema | boolean
  description?: string
  pattern?: string
  format?: string
}

interface Parameter { name: string; in: 'path' | 'query'; required?: boolean; description?: string; schema: Schema }
interface MediaType { schema?: Schema }
interface Operation {
  operationId?: string
  summary?: string
  description?: string
  parameters?: Parameter[]
  requestBody?: { required?: boolean; content: Record<string, MediaType> }
  responses: Record<string, { description?: string; content?: Record<string, MediaType> }>
}
export interface Document {
  openapi: string
  info: { title: string; version: string }
  components: { schemas: Record<string, Schema> }
  paths: Record<string, Record<string, Operation>>
}

/** The keywords handled, plus those that only validate (the API checks them; types don't). */
const KEYWORDS = new Set([
  '$ref', 'type', 'enum', 'anyOf', 'allOf', 'oneOf', 'discriminator', 'properties', 'required', 'items',
  'additionalProperties', 'description', 'pattern', 'format', 'example', 'default', 'minimum', 'maximum',
  'minLength', 'maxLength', 'minItems', 'maxItems',
])

const JSON_TYPE = 'application/json'
const ARROW_TYPE = 'application/vnd.apache.arrow.stream'

function fail(where: string, message: string): never {
  throw new Error(`${where}: ${message}`)
}

const literal = (value: unknown) => (typeof value === 'string' ? `'${value.replace(/[\\']/g, '\\$&')}'` : JSON.stringify(value))
const propertyKey = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : literal(name))
const refName = (ref: string, where: string) => ref.match(/^#\/components\/schemas\/(.+)$/)?.[1] ?? fail(where, `can't follow ${ref}`)

/** A doc comment holding `text`, indented; nothing when there is no text. */
function comment(text: string | undefined, indent: string): string {
  if (!text) return ''
  const lines = text.replace(/\*\//g, '*\\/').split('\n')
  if (lines.length === 1) return `${indent}/** ${lines[0]} */\n`
  return `${indent}/**\n${lines.map((line) => `${indent} * ${line}`.trimEnd()).join('\n')}\n${indent} */\n`
}

/** Parenthesizes a union or intersection inside another type. */
const group = (type: string) => (/[|&]/.test(type) && !/^[{(]/.test(type) ? `(${type})` : type)

/** A string member that only widens an enum: the API's open enums ("any other string"). */
function widensEnum(member: Schema, members: Schema[]): boolean {
  const plain = member.type === 'string' && !member.enum && !member.$ref && !member.pattern && !member.format
  return plain && members.some((m) => m !== member && m.type === 'string' && m.enum !== undefined)
}

/** The TypeScript type of a schema. */
export function typeOf(schema: Schema, indent: string, where: string): string {
  for (const key of Object.keys(schema)) if (!KEYWORDS.has(key)) fail(where, `unhandled keyword "${key}"`)
  if (schema.$ref) return `Schemas[${literal(refName(schema.$ref, where))}]`
  if (schema.allOf) return schema.allOf.map((s, i) => group(typeOf(s, indent, `${where}.allOf[${i}]`))).join(' & ')
  const members = schema.anyOf ?? schema.oneOf
  if (members) {
    const parts: string[] = []
    let open = false
    members.forEach((member, i) => {
      if (widensEnum(member, members)) open = true
      else parts.push(group(typeOf(member, indent, `${where}.anyOf[${i}]`)))
    })
    // Listed values autocomplete; `string & {}` keeps any other string allowed without
    // swallowing the list, so a value added later within v1 still type-checks.
    if (open) parts.push('(string & {})')
    return [...new Set(parts)].join(' | ')
  }
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : []
  if (schema.enum) {
    const values = schema.enum.map(literal)
    if (types.includes('null') && !schema.enum.includes(null)) values.push('null')
    return values.join(' | ')
  }
  if (types.length === 0) return 'unknown'
  return types.map((type) => primitive(type, schema, indent, where)).join(' | ')
}

function primitive(type: string, schema: Schema, indent: string, where: string): string {
  switch (type) {
    case 'string': return 'string'
    case 'number':
    case 'integer': return 'number'
    case 'boolean': return 'boolean'
    case 'null': return 'null'
    case 'array': return schema.items ? `${group(typeOf(schema.items, indent, `${where}.items`))}[]` : 'unknown[]'
    case 'object': return objectType(schema, indent, where)
    default: return fail(where, `unhandled type "${type}"`)
  }
}

function objectType(schema: Schema, indent: string, where: string): string {
  const properties = Object.entries(schema.properties ?? {})
  const extra = schema.additionalProperties
  if (properties.length === 0) {
    if (extra === false) return 'Record<string, never>'
    if (extra === undefined || extra === true) return '{ [key: string]: unknown }'
    return `{ [key: string]: ${typeOf(extra, indent, `${where}.additionalProperties`)} }`
  }
  if (typeof extra === 'object') fail(where, 'additionalProperties beside properties')
  const required = new Set(schema.required ?? [])
  const inner = `${indent}  `
  const lines = properties.map(([name, property]) => comment(property.description, inner)
    + `${inner}${propertyKey(name)}${required.has(name) ? '' : '?'}: ${typeOf(property, inner, `${where}.${name}`)}\n`)
  return `{\n${lines.join('')}${indent}}`
}

// --- Operations ---------------------------------------------------------------------------

/** The units a quantity parameter's pattern accepts, `(pc|ly)` at its end, or null. */
export function unitsOf(pattern: string): string[] | null {
  const match = /\(([A-Za-z_]+(?:\|[A-Za-z_]+)*)\)\\s\*\$$/.exec(pattern)
  return match?.[1]?.split('|') ?? null
}

/** The values of a comma-separated list parameter, `^(?:a|b)(?:,(?:a|b))*$`, or null. */
export function listOf(pattern: string): string[] | null {
  const match = /^\^\(\?:([\w|]+)\)\(\?:,\(\?:\1\)\)\*\$$/.exec(pattern)
  return match?.[1]?.split('|') ?? null
}

/** The patterns of a plain number (ra, dec, parallax_over_error_min), signed or not. */
const NUMBER_PATTERNS = new Set([String.raw`^\s*[-+]?(\d+(\.\d*)?|\.\d+)\s*$`, String.raw`^\s*(\d+(\.\d*)?|\.\d+)\s*$`])

/** What the SDK takes for a query parameter, and what the client needs to send it. */
function queryParameter(parameter: Parameter, where: string): { type: string; units?: string[] } {
  const schema = parameter.schema
  if (schema.$ref || schema.anyOf || schema.allOf) fail(where, 'a query parameter must be a plain schema')
  if (schema.enum) {
    // A flag the API takes only as "true", leaving it out meaning every result.
    if (schema.enum.length === 1 && schema.enum[0] === 'true') return { type: 'true' }
    return { type: schema.enum.map(literal).join(' | ') }
  }
  if (schema.type === 'integer' || schema.type === 'number') return { type: 'number' }
  if (schema.type !== 'string') fail(where, `unhandled parameter type ${JSON.stringify(schema.type)}`)
  if (schema.pattern) {
    const units = unitsOf(schema.pattern)
    if (units) {
      const kinds = [...new Set(units.map((unit) => parseUnit(unit).kind))]
      if (kinds.length !== 1) fail(where, `its units ${units.join(', ')} aren't of one kind`)
      const texts = units.map((unit) => `\`\${number} ${unit}\``).join(' | ')
      return { type: `${texts} | Quantity<${literal(kinds[0])}>`, units }
    }
    if (NUMBER_PATTERNS.has(schema.pattern)) return { type: 'number' }
    const values = listOf(schema.pattern)
    if (values) return { type: `readonly (${values.map(literal).join(' | ')})[]` }
  }
  return { type: 'string' }
}

export interface OperationEntry {
  id: string
  method: string
  path: string
  query: Record<string, { units?: string[] }>
  response: 'json' | 'arrow'
  paged: boolean
}

/** Whether a response schema is a page of a list: `data` an array and `metadata.page`. */
function isPaged(schema: Schema | undefined, schemas: Record<string, Schema>): boolean {
  const resolve = (s: Schema | undefined) => (s?.$ref ? schemas[refName(s.$ref, 'paged')] : s)
  const body = resolve(schema)
  const data = resolve(body?.properties?.data)
  const metadata = resolve(body?.properties?.metadata)
  return data?.type === 'array' && metadata?.properties?.page !== undefined
}

/** The SDK's src/api.ts for a document. */
export function generate(doc: Document): string {
  const schemas = doc.components.schemas
  const out: string[] = []
  out.push(
    '// Generated from packages/sdk/openapi.json by scripts/generate.ts: `pnpm --filter @arcosmos/sdk generate`.',
    `// ${doc.info.title} ${doc.info.version}, OpenAPI ${doc.openapi}. Don't edit by hand.`,
    "import type { Quantity } from '@arcosmos/astronomy'",
    '',
    '/** Every schema the API\'s responses and request bodies are made of, by its name in the document. */',
    'export interface Schemas {',
  )
  for (const [name, schema] of Object.entries(schemas)) {
    out.push(`${comment(schema.description, '  ')}  ${propertyKey(name)}: ${typeOf(schema, '  ', name)}`)
  }
  out.push('}', '')

  const entries: OperationEntry[] = []
  const errorCodes = new Map<string, Set<string>>()
  out.push('/** Every operation of the API by its operationId: what it takes and what it gives. */', 'export interface Operations {')
  for (const [path, methods] of Object.entries(doc.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const where = `${method.toUpperCase()} ${path}`
      const id = op.operationId ?? fail(where, 'no operationId')
      const parameters = op.parameters ?? []
      for (const p of parameters) if (p.in !== 'path' && p.in !== 'query') fail(where, `a parameter in ${p.in}`)
      const pathParams = parameters.filter((p) => p.in === 'path')
      const queryParams = parameters.filter((p) => p.in === 'query')
      const query: OperationEntry['query'] = {}
      const queryLines = queryParams.map((p) => {
        const { type, units } = queryParameter(p, `${where} ${p.name}`)
        query[p.name] = units ? { units } : {}
        return `${comment(p.description, '      ')}      ${propertyKey(p.name)}${p.required ? '' : '?'}: ${type}\n`
      })
      const success = op.responses['200'] ?? op.responses['201'] ?? fail(where, 'no 200 or 201 response')
      const json = success.content?.[JSON_TYPE]?.schema
      const arrow = success.content?.[ARROW_TYPE]
      if (!json && !arrow) fail(where, 'a success response that is neither JSON nor Arrow')
      const body = op.requestBody?.content[JSON_TYPE]?.schema
      if (op.requestBody && !body) fail(where, 'a request body that is not JSON')
      const errors: string[] = []
      for (const [status, response] of Object.entries(op.responses)) {
        if (status.startsWith('2')) continue
        const schema = response.content?.[JSON_TYPE]?.schema
        if (!schema) fail(where, `a ${status} response that is not JSON`)
        const type = typeOf(schema, '    ', `${where} ${status}`)
        if (!errors.includes(type)) errors.push(type)
        for (const ref of schema.$ref ? [schema.$ref] : (schema.anyOf ?? schema.oneOf ?? []).map((s) => s.$ref ?? '')) {
          const name = refName(ref, where)
          const code = schemas[name]?.properties?.error?.properties?.code?.enum?.[0]
          if (typeof code !== 'string') fail(where, `${name} isn't an error envelope`)
          errorCodes.set(code, (errorCodes.get(code) ?? new Set()).add(name))
        }
      }
      const paged = json !== undefined && isPaged(json, schemas)
      entries.push({ id, method: method.toUpperCase(), path, query, response: json ? 'json' : 'arrow', paged })
      out.push(
        `${comment([op.summary, `\`${where}\``].filter(Boolean).join('\n\n'), '  ')}  ${id}: {`,
        `    path: ${pathParams.length ? `{ ${pathParams.map((p) => `${propertyKey(p.name)}: string`).join('; ')} }` : 'Record<string, never>'}`,
        `    query: ${queryLines.length ? `{\n${queryLines.join('')}    }` : 'Record<string, never>'}`,
        `    body: ${body ? typeOf(body, '    ', `${where} body`) : 'never'}`,
        `    response: ${json ? typeOf(json, '    ', `${where} 200`) : 'Response'}`,
        `    error: ${errors.join(' | ') || 'never'}`,
        '  }',
      )
    }
  }
  out.push('}', '')

  out.push(
    '/** Every error code the API answers with, and the `details` each carries (undefined when none). */',
    'export interface ErrorDetails {',
  )
  for (const [code, names] of errorCodes) {
    // A code can come from more than one schema (not_found: an unknown name, with suggestions,
    // or a missing catalog, without), so its details are the union of theirs.
    const details = new Set<string>()
    for (const name of names) {
      const error = schemas[name]?.properties?.error
      const schema = error?.properties?.details
      if (schema) details.add(group(typeOf(schema, '  ', `${name}.details`)))
      if (!schema || !error?.required?.includes('details')) details.add('undefined')
    }
    out.push(`  ${propertyKey(code)}: ${[...details].join(' | ')}`)
  }
  out.push('}', '')

  out.push(
    '/** How the client sends each operation: its method and path, the units each quantity parameter accepts, and how it answers. */',
    'export const OPERATIONS = {',
  )
  for (const e of entries) {
    const query = Object.entries(e.query)
      .map(([name, info]) => `${propertyKey(name)}: ${info.units ? `{ units: [${info.units.map(literal).join(', ')}] }` : '{}'}`)
      .join(', ')
    out.push(`  ${e.id}: { method: ${literal(e.method)}, path: ${literal(e.path)}, query: {${query ? ` ${query} ` : ''}}, response: ${literal(e.response)}, paged: ${e.paged} },`)
  }
  out.push('} as const', '')
  return out.join('\n')
}
