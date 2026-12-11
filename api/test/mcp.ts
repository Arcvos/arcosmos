// Calls to the MCP endpoint (src/mcp/server.ts) as a client of MCP's 2026-07-28 revision
// sends them: one JSON-RPC request per POST, its method in Mcp-Method (and a tool's name in
// Mcp-Name), its protocol version and client in the params' _meta. The endpoint answers
// each with plain JSON.
import { exports } from 'cloudflare:workers'
import { TEST_KEY } from './fixture-keys.ts'

export const PROTOCOL_VERSION = '2026-07-28'

const META = {
  'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
  'io.modelcontextprotocol/clientInfo': { name: 'arcosmos-tests', version: '0' },
  'io.modelcontextprotocol/clientCapabilities': {},
}

/**
 * A request to /mcp for one JSON-RPC method, with the test file's key unless `headers`
 * names another Authorization (an empty one sends none).
 */
export function mcpInit(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}): RequestInit {
  const h = new Headers({
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': PROTOCOL_VERSION,
    'mcp-method': method,
    authorization: `Bearer ${TEST_KEY.secret}`,
  })
  if (method === 'tools/call') h.set('mcp-name', String(params.name))
  for (const [name, value] of Object.entries(headers)) {
    if (value === '') h.delete(name)
    else h.set(name, value)
  }
  return { method: 'POST', headers: h, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: META } }) }
}

/** Sends one JSON-RPC method to /mcp. */
export async function mcp(method: string, params?: Record<string, unknown>, headers?: Record<string, string>) {
  const response = await exports.default.fetch(new Request('https://api.test/mcp', mcpInit(method, params, headers)))
  const text = await response.text()
  return { response, body: text ? JSON.parse(text) : null }
}

export interface ToolAnswer<T = any> {
  isError: boolean
  /** The tool's text, parsed: its answer, or `{ error }`; the text itself where it isn't JSON (the SDK's own refusals). */
  value: T
  /** The text as sent, to measure. */
  text: string
}

/** The answer a tool call's result carries. */
export function toolAnswer(result: { content: { type: string; text: string }[]; isError?: boolean }): ToolAnswer {
  const text = result.content.map((c) => c.text).join('')
  let value: unknown = text
  try {
    value = JSON.parse(text)
  } catch {
    // The SDK writes its refusal of arguments as text.
  }
  return { isError: result.isError ?? false, value, text }
}

/** Calls a tool with the test file's key. */
export async function callTool<T = any>(name: string, args: Record<string, unknown>): Promise<ToolAnswer<T>> {
  const { body } = await mcp('tools/call', { name, arguments: args })
  if (!body.result) throw new Error(`tools/call ${name} failed: ${JSON.stringify(body)}`)
  return toolAnswer(body.result)
}
