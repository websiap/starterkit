import { McpServer, WebStandardStreamableHTTPServerTransport, fromJsonSchema, type CallToolResult, type JsonSchemaType } from '@modelcontextprotocol/server'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { APP_NAME } from '@/app.config'
import { adminRefusal } from '@/server/admin-access'
import { database } from '@/server/db'
import { callTool, denial, tools, type ToolCaller, type ToolRegistry } from '@/server/tools'
import type { Env } from '@/server/types'
import type { McpScope } from './contract'
import { t } from '@/locale'

// The MCP endpoint: exact `/mcp`, POST only (docs/mcp/SPEC.md 6). Mounted by src/index.tsx before the page middleware.
// Each request authenticates its Bearer token (`mcpAuthenticate`), builds a server and a transport for that one
// request, and lets the SDK answer in plain JSON. Nothing about the caller outlives the request. Tools come from the
// registry; every call goes through `callTool`, which checks scope and access again and writes the audit line.
// Responses are built here (`c.json` with explicit headers), never by `c.header`: Hono drops those for a raw `Response`.

export const MAX_REQUEST_BYTES = 128 * 1024
export const MAX_RESULT_BYTES = 1024 * 1024

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

type Meta = NonNullable<Awaited<ReturnType<ReturnType<typeof database>['mcpMetadata']>>>
type McpEnv = { Bindings: Env['Bindings']; Variables: { meta: Meta; headers: Record<string, string> } }

/** The Bearer challenge. `resource_metadata` is how a client finds the authorization server (RFC 9728). */
const challenge = (meta: Meta, error?: { code: 'invalid_token' | 'insufficient_scope'; scope?: McpScope }) =>
  'Bearer ' + [
    error ? `error="${error.code}"` : '',
    error?.scope ? `scope="${error.scope}"` : '',
    `resource_metadata="${meta.issuer}/.well-known/oauth-protected-resource/mcp"`,
  ].filter(Boolean).join(', ')

const jsonrpcError = (code: number, message: string) => ({ jsonrpc: '2.0', id: null, error: { code, message } })

/** The tool name of a `tools/call` request, or null for any other message. */
const toolNameOf = (body: unknown) => {
  const message = body as { method?: unknown; params?: { name?: unknown } } | null
  return message?.method === 'tools/call' && typeof message.params?.name === 'string' ? message.params.name : null
}

/** A server for one caller: only the tools that caller's scopes and role allow, so the list and the calls agree. */
function serverFor(registry: ToolRegistry, db: ReturnType<typeof database>, caller: ToolCaller, env: Cloudflare.Env) {
  const server = new McpServer({ name: APP_NAME, version: '1.0.0' })
  for (const tool of registry.values()) {
    if (denial(tool, caller) !== null) continue
    server.registerTool(
      tool.id,
      {
        description: tool.description,
        inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema as JsonSchemaType),
        outputSchema: fromJsonSchema<Record<string, unknown>>(tool.outputSchema as JsonSchemaType),
        annotations: { readOnlyHint: tool.kind === 'read', destructiveHint: tool.hints?.destructive ?? false, idempotentHint: tool.hints?.idempotent },
      },
      async (args): Promise<CallToolResult> => {
        const outcome = await callTool(registry, db, caller, tool.id, args, env)
        if (!outcome.ok) return { isError: true, content: [{ type: 'text', text: outcome.message }] }
        const text = JSON.stringify(outcome.data)
        if (new TextEncoder().encode(text).byteLength > MAX_RESULT_BYTES) {
          return { isError: true, content: [{ type: 'text', text: t('Hasil terlalu besar. Minta lebih sedikit data, misalnya dengan limit yang lebih kecil.') }] }
        }
        return { content: [{ type: 'text', text }], structuredContent: outcome.data as Record<string, unknown> }
      },
    )
  }
  return server
}

/** The `/mcp` routes over `registry` (the build's tools; a test passes its own). */
export function createMcpEndpoint(registry: ToolRegistry = tools) {
  const app = new Hono<McpEnv>()

  // MCP off is a 404. A request with an Origin must come from this site or an allowed client's browser origin.
  app.use('/mcp', async (c, next) => {
    const meta = await database(c.env).mcpMetadata()
    if (!meta) return c.json({ error: 'not_found' }, 404, NO_STORE)
    const origin = c.req.header('Origin')
    let headers: Record<string, string> = NO_STORE
    if (origin) {
      if (origin !== meta.issuer && !meta.origins.includes(origin)) return c.json({ error: 'forbidden_origin' }, 403, NO_STORE)
      headers = { ...NO_STORE, 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Expose-Headers': 'WWW-Authenticate, Retry-After' }
    }
    c.set('meta', meta)
    c.set('headers', headers)
    await next()
  })

  app.options('/mcp', c => c.body(null, 204, {
    ...c.var.headers,
    ...(c.req.header('Origin') ? { 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, MCP-Protocol-Version', 'Access-Control-Max-Age': '600' } : {}),
  }))

  app.post('/mcp', bodyLimit({ maxSize: MAX_REQUEST_BYTES, onError: c => c.json(jsonrpcError(-32600, t('Permintaan terlalu besar.')), 413, NO_STORE) }), async (c) => {
    const { meta, headers } = c.var
    const db = database(c.env)

    const token = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
    if (!token) return c.json({ error: 'unauthorized' }, 401, { ...headers, 'WWW-Authenticate': challenge(meta) })
    const auth = await db.mcpAuthenticate(token)
    if (!auth.ok) {
      if (auth.reason === 'disabled') return c.json({ error: 'not_found' }, 404, headers)
      if (auth.reason === 'rate_limited') return c.json({ error: 'rate_limited' }, 429, { ...headers, 'Retry-After': String(Math.max(1, Math.ceil(auth.retryAfter ?? 1))) })
      return c.json({ error: 'invalid_token' }, 401, { ...headers, 'WWW-Authenticate': challenge(meta, { code: 'invalid_token' }) })
    }
    const adminTools = auth.user.role === 'admin' && await adminRefusal(c.env, auth.user, { method: 'POST', path: '/mcp' }) === null
    const caller: ToolCaller = { user: auth.user, grantId: auth.grantId, scopes: auth.scopes, adminTools }

    let body: unknown
    try { body = JSON.parse(await c.req.text()) } catch { return c.json(jsonrpcError(-32700, 'Parse error'), 400, headers) }
    // One message per request: a batch would run many calls on one authentication and one rate-limit hit.
    if (Array.isArray(body)) return c.json(jsonrpcError(-32600, t('Batch tidak didukung.')), 400, headers)

    // A tool the grant lacks the scope for is an OAuth challenge, not a protocol error: the client may ask for more.
    // (Every other denial leaves the tool unregistered below, so it answers like a name that does not exist.)
    const tool = registry.get(toolNameOf(body) ?? '')
    if (tool && denial(tool, caller) === 'insufficient_scope') {
      return c.json({ error: 'insufficient_scope' }, 403, { ...headers, 'WWW-Authenticate': challenge(meta, { code: 'insufficient_scope', scope: tool.scope }) })
    }

    const server = serverFor(registry, db, caller, c.env)
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    const answer = await transport.handleRequest(c.req.raw, { parsedBody: body })
    const out = new Response(answer.body, answer)
    for (const [name, value] of Object.entries(headers)) out.headers.set(name, value)
    return out
  })

  app.all('/mcp', c => c.json({ error: 'method_not_allowed' }, 405, { ...c.var.headers, Allow: 'POST, OPTIONS' }))
  return app
}

export const mcpEndpoint = createMcpEndpoint()
