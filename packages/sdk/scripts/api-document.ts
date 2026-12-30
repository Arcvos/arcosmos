// The API's OpenAPI document, built from its source exactly as the Worker serves it at
// GET /api/v1/openapi.json, with no server, database or key: that route is public and reads
// nothing. Node runs the API's source as it is, since its types can be erased (erasableSyntaxOnly
// in api/tsconfig.json).
import type { Document } from './openapi-types.ts'

/** The API's app, imported through a computed path so the SDK's type check stays out of api/. */
const API_ENTRY = new URL('../../../api/src/index.ts', import.meta.url).href

export async function apiDocument(): Promise<Document> {
  const { default: app } = await import(/* @vite-ignore */ API_ENTRY) as {
    default: { request(path: string, init: RequestInit, env: object): Response | Promise<Response> }
  }
  const response = await app.request('/api/v1/openapi.json', {}, {})
  if (!response.ok) throw new Error(`The API answered ${response.status} for its OpenAPI document`)
  return await response.json() as Document
}
