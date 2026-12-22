import { env, exports } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import type { Note, NoteSummary } from '@/features/notes/contract'
import { plugins, resolvePlugins } from '@/server/plugins'
import { definePlugin } from '@/server/plugin'
import { defineTool } from '@/server/tool'
import { resolveTools } from '@/server/tools'
import { accountSession, call, loginName, ORIGIN, pluginEnabled } from '../../../tests/helpers'
import type { McpScope } from './contract'
import { createMcpEndpoint, MAX_REQUEST_BYTES, MAX_RESULT_BYTES } from './transport'
import { BASE_URL, inMain, issue, latestUserId, mcpWorld, saveMcp } from './testing'

// The /mcp endpoint through the real Worker, Durable Object and tools (docs/mcp/SPEC.md 6), with real tokens from the
// real issuance function. Requests carry no Origin unless a test sets one, like a server-side client.

const REVISION = '2025-11-25'
const BOTH: McpScope[] = ['mcp:read', 'mcp:write']

type Reply = { result?: { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: any; tools?: any[] }; error?: { code: number; message: string } }

const rpc = (id: number, method: string, params?: unknown) => ({ jsonrpc: '2.0', id, method, params })

function request(token: string | null, body: unknown, headers: Record<string, string> = {}, method = 'POST') {
  return new Request(`${ORIGIN}/mcp`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': REVISION,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: method === 'POST' || method === 'PUT' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  })
}
const mcp = (token: string | null, body: unknown, headers?: Record<string, string>, method?: string) => exports.default.fetch(request(token, body, headers, method))

/** One tool call; the JSON-RPC reply. */
const tool = async (token: string, name: string, args: unknown = {}) => (await mcp(token, rpc(1, 'tools/call', { name, arguments: args }))).json<Reply>()
/** The structured data of a call that must have succeeded. */
async function data<T>(token: string, name: string, args: unknown = {}) {
  const reply = await tool(token, name, args)
  if (!reply.result || reply.result.isError) throw new Error(`${name} failed: ${JSON.stringify(reply)}`)
  return reply.result.structuredContent as T
}

/** The world of mcpWorld() plus a second member. */
async function world() {
  const base = await mcpWorld()
  const bob = await accountSession(base.admin, 'bob')
  return { ...base, bob, bobId: await latestUserId() }
}
const draft = { title: 'Rencana', content: 'Baris satu', status: 'draft' }

describe('/mcp authentication', () => {
  it('challenges a missing token, a cookie-only request and an unknown token with the metadata URL', async () => {
    const { alice } = await world()
    const metadata = `resource_metadata="${BASE_URL}/.well-known/oauth-protected-resource/mcp"`
    const missing = await mcp(null, rpc(1, 'tools/list'))
    expect(missing.status).toBe(401)
    expect(missing.headers.get('www-authenticate')).toBe(`Bearer ${metadata}`)
    expect(missing.headers.get('cache-control')).toBe('no-store')

    const cookieOnly = await mcp(null, rpc(1, 'tools/list'), { Cookie: alice })
    expect(cookieOnly.status).toBe(401)

    const unknown = await mcp('not-a-token', rpc(1, 'tools/list'))
    expect(unknown.status).toBe(401)
    expect(unknown.headers.get('www-authenticate')).toBe(`Bearer error="invalid_token", ${metadata}`)
  })

  it('answers 404 and runs nothing while MCP is off', async () => {
    const { admin, aliceId } = await world()
    const { accessToken } = await issue(aliceId, BOTH)
    expect((await saveMcp(admin, { 'mcp.enabled': false })).status).toBe(200)
    expect((await mcp(accessToken, rpc(1, 'tools/list'))).status).toBe(404)
    expect((await mcp(null, rpc(1, 'tools/list'))).status).toBe(404)
  })

  it('stops a token once its grant is revoked', async () => {
    const { admin, aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    expect((await mcp(accessToken, rpc(1, 'tools/list'))).status).toBe(200)
    expect((await call('/api/admin/mcp/revoke-all', { method: 'POST', cookie: admin })).status).toBe(200)
    expect((await mcp(accessToken, rpc(1, 'tools/list'))).status).toBe(401)
  })
})

describe('/mcp request boundary', () => {
  it('answers GET and DELETE with 405 before the transport can open a stream', async () => {
    const { aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    for (const method of ['GET', 'DELETE']) {
      for (const token of [accessToken, null]) {
        const response = await mcp(token, undefined, { Accept: 'text/event-stream' }, method)
        expect(response.status).toBe(405)
        expect(response.headers.get('allow')).toBe('POST, OPTIONS')
        expect(response.headers.get('content-type')).toContain('application/json')
      }
    }
  })

  it('refuses a foreign Origin and allows this site and an allowed client with narrow CORS', async () => {
    const { aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    const foreign = await mcp(accessToken, rpc(1, 'tools/list'), { Origin: 'https://evil.example' })
    expect(foreign.status).toBe(403)
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull()

    const own = await mcp(accessToken, rpc(1, 'tools/list'), { Origin: BASE_URL })
    expect(own.status).toBe(200)
    expect(own.headers.get('access-control-allow-origin')).toBe(BASE_URL)
    expect(own.headers.get('access-control-allow-credentials')).toBeNull()
    expect(own.headers.get('cache-control')).toBe('no-store')

    const preflight = await mcp(null, undefined, { Origin: BASE_URL }, 'OPTIONS')
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Authorization')
    expect((await mcp(null, undefined, { Origin: 'https://evil.example' }, 'OPTIONS')).status).toBe(403)
  })

  it('never answers an error with an HTML page (gate 6)', async () => {
    const { admin, aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    const bad = [
      await mcp(null, rpc(1, 'tools/list')), // 401
      await mcp('not-a-token', rpc(1, 'tools/list')), // 401
      await mcp(accessToken, rpc(1, 'tools/list'), { Origin: 'https://evil.example' }), // 403
      await mcp(accessToken, '{not json'), // 400
      await mcp(accessToken, undefined, {}, 'GET'), // 405
      await mcp(accessToken, rpc(1, 'tools/call', { name: 'notes.list', arguments: { limit: 'x' } })), // tool error, still JSON
    ]
    expect((await saveMcp(admin, { 'mcp.enabled': false })).status).toBe(200)
    bad.push(await mcp(accessToken, rpc(1, 'tools/list'))) // 404
    expect(bad.map(response => response.status)).toEqual([401, 401, 403, 400, 405, 200, 404])
    for (const response of bad) {
      expect(response.headers.get('content-type')).toContain('application/json')
      expect((await response.text()).trimStart().startsWith('<')).toBe(false)
    }
  })

  it('exposes the challenge to an allowed browser origin', async () => {
    await world()
    const response = await mcp(null, rpc(1, 'tools/list'), { Origin: BASE_URL })
    expect(response.status).toBe(401)
    expect(response.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate')
  })

  it('refuses a body that is too large, not JSON, or a batch, and a revision it does not serve', async () => {
    const { aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    const big = await mcp(accessToken, `{"pad":"${'x'.repeat(MAX_REQUEST_BYTES)}"}`)
    expect(big.status).toBe(413)
    expect((await mcp(accessToken, '{nope')).status).toBe(400)
    expect((await mcp(accessToken, [rpc(1, 'tools/list'), rpc(2, 'tools/list')])).status).toBe(400)
    expect((await mcp(accessToken, rpc(1, 'tools/list'), { 'MCP-Protocol-Version': '2026-07-28' })).status).toBe(400)
  })

  it('initializes with the chosen revision, tools only', async () => {
    const { aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    const response = await mcp(accessToken, rpc(1, 'initialize', { protocolVersion: REVISION, capabilities: {}, clientInfo: { name: 'test', version: '1' } }))
    const body = await response.json<{ result: { protocolVersion: string; capabilities: Record<string, unknown> } }>()
    expect(body.result.protocolVersion).toBe(REVISION)
    expect(Object.keys(body.result.capabilities)).toEqual(['tools'])
    expect(response.headers.get('mcp-session-id')).toBeNull()
  })
})

// These tools are the notes plugin's: a project that turns notes off has none to list or call.
const notesIt = it.skipIf(!pluginEnabled('notes'))

describe('/mcp tools', () => {
  notesIt('lists only what the grant may call, with behavior hints', async () => {
    const { aliceId } = await world()
    const readOnly = await (await mcp((await issue(aliceId, ['mcp:read'])).accessToken, rpc(1, 'tools/list'))).json<Reply>()
    expect(readOnly.result!.tools!.map(item => item.name)).toEqual(['auth.me', 'notes.get', 'notes.list'])
    const both = await (await mcp((await issue(aliceId, BOTH)).accessToken, rpc(1, 'tools/list'))).json<Reply>()
    const byName = Object.fromEntries(both.result!.tools!.map(item => [item.name, item]))
    expect(Object.keys(byName).sort()).toEqual(['auth.me', 'notes.create', 'notes.delete', 'notes.get', 'notes.list', 'notes.update'])
    expect(byName['notes.list'].annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(byName['notes.create'].annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(byName['notes.delete'].annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    expect(byName['notes.get'].inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
  })

  notesIt('challenges a write tool on a read-only grant, even though it was never listed, and runs nothing', async () => {
    const { alice, aliceId } = await world()
    const { accessToken } = await issue(aliceId, ['mcp:read'])
    const response = await mcp(accessToken, rpc(1, 'tools/call', { name: 'notes.create', arguments: draft }))
    expect(response.status).toBe(403)
    expect(response.headers.get('www-authenticate')).toContain('error="insufficient_scope", scope="mcp:write"')
    expect((await (await call('/api/notes', { cookie: alice })).json<ListPage<NoteSummary>>()).total).toBe(0)
  })

  notesIt('enforces manual token scopes at the real MCP endpoint', async () => {
    const { admin, alice } = await mcpWorld()
    await saveMcp(admin, { 'mcp.allowedClients': ['coding-agent'] })
    const create = async (scope: string) => {
      const response = await call('/api/mcp/connections', { method: 'POST', cookie: alice, body: { scope } })
      expect(response.status).toBe(201)
      return (await response.json<{ token: string }>()).token
    }
    const read = await create('mcp:read')
    const both = await create('mcp:read mcp:write')
    const listed = await (await mcp(read, rpc(1, 'tools/list'))).json<Reply>()
    expect(listed.result!.tools!.map(item => item.name)).toEqual(['auth.me', 'notes.get', 'notes.list'])
    expect((await mcp(read, rpc(1, 'tools/call', { name: 'notes.create', arguments: draft }))).status).toBe(403)
    const note = await data<Note>(both, 'notes.create', draft)
    expect(await data<Note>(read, 'notes.get', { id: note.id })).toMatchObject({ id: note.id, title: draft.title })
  })

  it('answers an unknown tool, and one the account may not use, as a protocol error', async () => {
    const { aliceId } = await world()
    const { accessToken } = await issue(aliceId, BOTH)
    for (const name of ['nope', 'notes.nope', 'admin.everything']) {
      expect((await tool(accessToken, name)).error).toMatchObject({ code: -32602 })
    }
  })

  notesIt('refuses an argument a tool does not declare, so a forged owner never reaches it', async () => {
    const { aliceId, bobId } = await world()
    const { accessToken } = await issue(aliceId, BOTH)
    const reply = await tool(accessToken, 'notes.create', { ...draft, user_id: bobId })
    expect(reply.result?.isError).toBe(true)
  })

  it('returns the same account fields as the browser, for the account behind the token', async () => {
    const { alice, aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    const { user } = await (await call('/api/auth/me', { cookie: alice })).json<{ user: AuthUser }>()
    const me = await data<Record<string, unknown>>(accessToken, 'auth.me')
    expect(me).toMatchObject({ id: aliceId, username: loginName('alice'), role: 'member' })
    for (const [key, value] of Object.entries(me)) expect((user as Record<string, unknown>)[key]).toEqual(value)
  })

  notesIt('shares notes with the browser: HTTP creates, MCP reads and updates, HTTP sees it, MCP creates and deletes', async () => {
    const { alice, aliceId } = await world()
    const { accessToken } = await issue(aliceId, BOTH)

    const made = await (await call('/api/notes', { method: 'POST', cookie: alice, body: draft })).json<Note>()
    expect(await data<Note>(accessToken, 'notes.get', { id: made.id })).toMatchObject({ id: made.id, title: 'Rencana' })
    expect(await data<Note>(accessToken, 'notes.update', { id: made.id, ...draft, title: 'Diubah lewat MCP' })).toMatchObject({ title: 'Diubah lewat MCP' })
    expect((await (await call(`/api/notes/${made.id}`, { cookie: alice })).json<Note>()).title).toBe('Diubah lewat MCP')

    const created = await data<Note>(accessToken, 'notes.create', { ...draft, title: 'Dari MCP' })
    expect((await (await call(`/api/notes/${created.id}`, { cookie: alice })).json<Note>()).title).toBe('Dari MCP')
    expect((await data<{ items: NoteSummary[]; total: number }>(accessToken, 'notes.list')).total).toBe(2)
    expect(await data(accessToken, 'notes.delete', { id: created.id })).toEqual({ deleted: true })
    expect((await call(`/api/notes/${created.id}`, { cookie: alice })).status).toBe(404)
  })

  notesIt('keeps one account’s notes from another’s token, answering as if they were missing', async () => {
    const { alice, aliceId, bobId } = await world()
    const mine = await (await call('/api/notes', { method: 'POST', cookie: alice, body: draft })).json<Note>()
    const { accessToken } = await issue(bobId, BOTH)
    for (const [name, args] of [['notes.get', { id: mine.id }], ['notes.update', { id: mine.id, ...draft }], ['notes.delete', { id: mine.id }]] as const) {
      const reply = await tool(accessToken, name, args)
      expect(reply.result?.isError).toBe(true)
      expect(reply.result?.content[0]!.text).toMatch(/tidak ditemukan/i)
    }
    expect((await data<{ total: number }>(accessToken, 'notes.list')).total).toBe(0)
    expect((await call(`/api/notes/${mine.id}`, { cookie: alice })).status).toBe(200)
    void aliceId
  })

  notesIt('writes one audit line per call and never the arguments or the token', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const { aliceId } = await world()
    const { accessToken } = await issue(aliceId, BOTH)
    await tool(accessToken, 'notes.create', { ...draft, content: 'rahasia-isi-catatan' })
    const lines = info.mock.calls.map(([line]) => String(line))
    info.mockRestore()
    expect(lines).toHaveLength(1)
    expect(lines[0]).not.toContain('rahasia-isi-catatan')
    expect(lines[0]).not.toContain(accessToken)
  })
})

describe('a project plugin (gate 10)', () => {
  // A plugin folder with a `tools.ts`, as a project branch adds it: nothing in `main` names it.
  const none = { type: 'object', properties: {}, additionalProperties: false } as const
  const ping = defineTool<Record<string, never>, { pong: boolean }>({
    description: 'Answers pong.', kind: 'read', inputSchema: none,
    outputSchema: { type: 'object', properties: { pong: { type: 'boolean' } }, required: ['pong'], additionalProperties: false },
    parse: () => ({}),
    run: async () => ({ data: { pong: true } }),
  })
  // `base` stays active like the starter's own tools (`auth.me`); an empty registry would not advertise `tools` at all.
  const registryWith = (disabled: string[]) => resolveTools(
    { '/src/features/base/tools.ts': { default: { 'base.ping': ping } }, '/src/features/shop/tools.ts': { default: { 'shop.ping': ping } } },
    resolvePlugins({ '/src/features/base/plugin.ts': { default: definePlugin({ name: 'base' }) }, '/src/features/shop/plugin.ts': { default: definePlugin({ name: 'shop' }) } }, { disabled }),
  )

  it('gains its tool over /mcp, and loses it when disabled', async () => {
    const { aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    const list = async (disabled: string[]) =>
      (await (await createMcpEndpoint(registryWith(disabled)).fetch(request(accessToken, rpc(1, 'tools/list')), env)).json<Reply>()).result!.tools!.map(item => item.name)
    const call = async (disabled: string[]) =>
      (await createMcpEndpoint(registryWith(disabled)).fetch(request(accessToken, rpc(2, 'tools/call', { name: 'shop.ping', arguments: {} })), env)).json<Reply>()

    expect(await list([])).toEqual(['base.ping', 'shop.ping'])
    expect((await call([])).result?.structuredContent).toEqual({ pong: true })

    expect(await list(['shop'])).toEqual(['base.ping'])
    expect((await call(['shop'])).error?.code).toBe(-32602) // a name that does not exist
  })

  it('hides the admin tools from an admin a plugin refuses, and keeps the others', async () => {
    await world()
    const adminId = await inMain(state => state.storage.sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").one().id)
    const { accessToken } = await issue(adminId)
    const registry = resolveTools(
      { '/src/features/base/tools.ts': { default: { 'base.ping': ping, 'base.secret': { ...ping, access: 'admin' } } } },
      resolvePlugins({ '/src/features/base/plugin.ts': { default: definePlugin({ name: 'base' }) } }),
    )
    const list = async () => (await (await createMcpEndpoint(registry).fetch(request(accessToken, rpc(1, 'tools/list')), env)).json<Reply>()).result!.tools!.map(item => item.name)
    expect(await list()).toEqual(['base.ping', 'base.secret'])
    const probe = definePlugin({ name: 'probe', adminAccess: async (_, user, { path }) => (user.id === adminId && path === '/mcp' ? 'Tidak punya akses.' : null) })
    plugins.active.push(probe)
    try { expect(await list()).toEqual(['base.ping']) } finally { plugins.active.splice(plugins.active.indexOf(probe), 1) }
  })
})

describe('/mcp result cap', () => {
  const schema = { type: 'object', properties: { size: { type: 'integer' } }, required: ['size'], additionalProperties: false } as const
  const huge = defineTool<{ size: number }, { text: string }>({
    description: 'Returns text of the requested size.', kind: 'read', inputSchema: schema,
    outputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    parse: args => (typeof (args as { size?: unknown }).size === 'number' ? { size: (args as { size: number }).size } : null),
    run: async (_db, _user, { size }) => ({ data: { text: 'x'.repeat(size) } }),
  })
  const registry = resolveTools({ '/src/features/mcp/tools.ts': { default: { 'mcp.huge': huge } } }, resolvePlugins({ '/src/features/mcp/plugin.ts': { default: definePlugin({ name: 'mcp' }) } }))

  it('turns a result over 1 MiB into a bounded error, and passes one under it', async () => {
    const { aliceId } = await world()
    const { accessToken } = await issue(aliceId)
    const endpoint = createMcpEndpoint(registry)
    const run = async (size: number) => (await endpoint.fetch(request(accessToken, rpc(1, 'tools/call', { name: 'mcp.huge', arguments: { size } })), env)).json<Reply>()

    const small = await run(1000)
    expect(small.result?.isError).toBeFalsy()
    expect(small.result?.structuredContent.text).toHaveLength(1000)

    const big = await run(MAX_RESULT_BYTES)
    expect(big.result?.isError).toBe(true)
    expect(big.result?.content[0]!.text).toMatch(/terlalu besar/i)
    expect(JSON.stringify(big).length).toBeLessThan(1000)
  })
})
