// Rebuilds the SDK's copy of the API's contract from api/src:
//
// - openapi.json: the API's OpenAPI document, as GET /api/v1/openapi.json serves it;
// - src/api.ts: the types and operation table generated from it.
//
// Run after changing the API's routes or schemas: pnpm --filter @arcosmos/sdk generate.
// test/openapi.test.ts fails while either file is behind the API.
import { writeFileSync } from 'node:fs'
import { apiDocument } from './api-document.ts'
import { generate } from './openapi-types.ts'

const doc = await apiDocument()
const types = generate(doc)
writeFileSync(new URL('../openapi.json', import.meta.url), `${JSON.stringify(doc, null, 2)}\n`)
writeFileSync(new URL('../src/api.ts', import.meta.url), types)
const operations = Object.values(doc.paths).reduce((n, methods) => n + Object.keys(methods).length, 0)
console.log(`openapi.json and src/api.ts: ${operations} operations, ${Object.keys(doc.components.schemas).length} schemas`)
