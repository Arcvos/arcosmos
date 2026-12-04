// The SDK's copy of the API's contract is the API's: openapi.json is the document api/src
// serves, and src/api.ts is what the generator makes of it. Either falls behind when a route
// or schema changes; run `pnpm --filter @arcosmos/sdk generate` and commit both.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { apiDocument } from '../scripts/api-document.ts'
import { generate } from '../scripts/openapi-types.ts'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const AFTER_CHANGES = 'The API has changed since the SDK was generated: run pnpm --filter @arcosmos/sdk generate'

describe('the generated contract', () => {
  it('is the document the API serves', async () => {
    const served = await apiDocument()
    expect(JSON.parse(read('../openapi.json')), AFTER_CHANGES).toEqual(served)
  })

  it('is the types the generator makes', () => {
    expect(read('../src/api.ts') === generate(JSON.parse(read('../openapi.json'))), AFTER_CHANGES).toBe(true)
  })
})
