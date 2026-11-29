import { McpServer, WebStandardStreamableHTTPServerTransport, fromJsonSchema } from '@modelcontextprotocol/server'
import { describe, expect, it } from 'vitest'

/**
 * Protocol fixture for the chosen MCP revision (SPEC section 6). It runs the official SDK inside workerd with a
 * per-request server and transport, raw JSON Schema (no Zod in our code), and plain JSON responses. It touches no
 * database and no route of the app: it proves what the SDK serializes, before the app mounts it.
 */
const REVISION = '2025-11-25'

const echoSchema = {
  type: 'object',
  properties: { text: { type: 'string', maxLength: 20 } },
  required: ['text'],
  additionalProperties: false,
} as const

/** One request, one server, one transport: nothing survives the call. */
async function mcp(request: Request) {
  const server = new McpServer({ name: 'fixture', version: '0.0.0' })
  server.registerTool(
    'echo',
    { description: 'Return the given text.', inputSchema: fromJsonSchema<{ text: string }>(echoSchema) },
    async ({ text }) => ({ content: [{ type: 'text', text }] }),
  )
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}

const post = (body: unknown, extra: Record<string, string> = {}) =>
  mcp(
    new Request('https://example.test/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...extra },
      body: JSON.stringify(body),
    }),
  )

const rpc = (id: number, method: string, params?: unknown) => ({ jsonrpc: '2.0', id, method, params })

describe(`MCP ${REVISION} in workerd`, () => {
  it('answers initialize with the chosen revision as plain JSON', async () => {
    const response = await post(rpc(1, 'initialize', { protocolVersion: REVISION, capabilities: {}, clientInfo: { name: 'test', version: '1' } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('mcp-session-id')).toBeNull()
    const body = await response.json<{ result: { protocolVersion: string; capabilities: Record<string, unknown>; serverInfo: { name: string } } }>()
    expect(body.result.protocolVersion).toBe(REVISION)
    expect(Object.keys(body.result.capabilities)).toEqual(['tools'])
    expect(body.result.serverInfo.name).toBe('fixture')
  })

  it('lists tools with the JSON Schema we gave', async () => {
    const response = await post(rpc(2, 'tools/list'), { 'mcp-protocol-version': REVISION })
    const body = await response.json<{ result: { tools: { name: string; inputSchema: Record<string, unknown> }[] } }>()
    expect(body.result.tools.map(tool => tool.name)).toEqual(['echo'])
    expect(body.result.tools[0]!.inputSchema).toMatchObject({ type: 'object', required: ['text'], additionalProperties: false })
  })

  it('calls a tool', async () => {
    const response = await post(rpc(3, 'tools/call', { name: 'echo', arguments: { text: 'halo' } }), { 'mcp-protocol-version': REVISION })
    const body = await response.json<{ result: { content: { type: string; text: string }[]; isError?: boolean } }>()
    expect(body.result.content).toEqual([{ type: 'text', text: 'halo' }])
    expect(body.result.isError).toBeFalsy()
  })

  it('rejects arguments the schema forbids as a tool error, without running the tool', async () => {
    for (const args of [{ text: 'x'.repeat(21) }, { text: 'ok', owner: 'someone-else' }, {}]) {
      const response = await post(rpc(4, 'tools/call', { name: 'echo', arguments: args }), { 'mcp-protocol-version': REVISION })
      expect(response.status).toBe(200)
      const body = await response.json<{ result: { isError: boolean; content: { text: string }[] } }>()
      expect(body.result.isError).toBe(true)
      expect(body.result.content[0]!.text).toMatch(/^Input validation error/)
    }
  })

  it('answers an unknown tool with a protocol error', async () => {
    const response = await post(rpc(5, 'tools/call', { name: 'nope', arguments: {} }), { 'mcp-protocol-version': REVISION })
    expect(await response.json()).toEqual({ jsonrpc: '2.0', id: 5, error: { code: -32602, message: 'Tool nope not found' } })
  })

  // Observed, not wanted: the raw transport opens a long-lived event stream for GET even without sessions. SPEC section 6
  // answers GET and DELETE with 405 and no streams, so the app's /mcp route must refuse them before the transport. If the
  // SDK ever refuses them itself, this test fails and the route can drop its own check.
  it('opens an event stream for GET: the route must answer 405 itself', async () => {
    const response = await mcp(new Request('https://example.test/mcp', { method: 'GET', headers: { accept: 'text/event-stream' } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    await response.body?.cancel()
  })

  it('refuses a protocol version header it does not serve', async () => {
    const response = await post(rpc(6, 'tools/list'), { 'mcp-protocol-version': '1999-01-01' })
    expect(response.status).toBe(400)
  })
})
