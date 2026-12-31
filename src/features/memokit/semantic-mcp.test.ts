import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, call, ORIGIN } from '../../../tests/helpers'
import { BASE_URL, CLAUDE, issue, latestUserId, mcpWorld } from '../mcp/testing'
import type { McpScope } from '../mcp/contract'
import memokitTools, { consent, CONSENT_WRITE_TOOLS } from './tools'

type RpcReply = { result?: { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: unknown; tools?: { name: string }[] }; error?: unknown }
const REVISION = '2025-11-25'
const rpc = (id: number, method: string, params?: unknown) => ({ jsonrpc: '2.0', id, method, params })
const request = (token: string, body: unknown) => new Request(`${ORIGIN}/mcp`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': REVISION, Authorization: `Bearer ${token}` },
  body: JSON.stringify(body),
})
const invoke = async (token: string, name: string, args: Record<string, unknown> = {}) => {
  const response = await exports.default.fetch(request(token, rpc(1, 'tools/call', { name, arguments: args })))
  return response.json<RpcReply>()
}
const result = async <T>(token: string, name: string, args: Record<string, unknown> = {}) => {
  const reply = await invoke(token, name, args)
  if (!reply.result || reply.result.isError) throw new Error(`${name} failed: ${JSON.stringify(reply)}`)
  return reply.result.structuredContent as T
}
const stored = async <T>(token: string, name: string, args: Record<string, unknown> = {}) => {
  const fenced = await result<{ result: string }>(token, name, args)
  const match = fenced.result.match(/<memokit-stored-data>([\s\S]*)<\/memokit-stored-data>/)
  if (!match) throw new Error(`${name} returned no fenced data: ${fenced.result}`)
  return JSON.parse(match[1]!.replaceAll('memokit-stored\\-data', 'memokit-stored-data')) as T
}
const BOTH: McpScope[] = ['mcp:read', 'mcp:write']

async function actors() {
  const base = await mcpWorld()
  const bob = await accountSession(base.admin, 'bob')
  const bobId = await latestUserId()
  return { ...base, bob, bobId }
}

/** Calls use OAuth-issued access tokens and the real Worker MCP transport, not direct tool implementations. */
describe('Memokit MCP tools over OAuth', () => {
  it('lists declared tools and enforces the real read/write scopes', async () => {
    const { aliceId } = await mcpWorld()
    const readToken = (await issue(aliceId, ['mcp:read'])).accessToken
    const listing = await exports.default.fetch(request(readToken, rpc(1, 'tools/list'))).then(response => response.json<RpcReply>())
    const names = listing.result?.tools?.map(tool => tool.name) ?? []
    expect(names).toEqual(expect.arrayContaining(['memokit.recall', 'memokit.search', 'memokit.get', 'memokit.list', 'memokit.stats', 'memokit.space_list', 'memokit.doc_get', 'memokit.doc_list', 'memokit.graph']))
    const denied = await exports.default.fetch(request(readToken, rpc(2, 'tools/call', { name: 'memokit.remember', arguments: { content: 'read scope must not write' } })))
    expect(denied.status).toBe(403)
    expect(denied.headers.get('www-authenticate')).toContain('insufficient_scope')
    const writeToken = (await issue(aliceId, BOTH)).accessToken
    expect((await stored<{ content: string }>(writeToken, 'memokit.remember', { content: 'authorized write' })).content).toBe('authorized write')
  })

  it('refuses forged fields and applies privacy masking and tombstone refusal', async () => {
    const { aliceId } = await mcpWorld()
    const token = (await issue(aliceId, BOTH)).accessToken
    expect((await invoke(token, 'memokit.remember', { content: 'forged owner', user_id: 1 })).result?.isError).toBe(true)
    const masked = await stored<{ content: string; redacted: boolean }>(token, 'memokit.remember', { content: 'token=sk-proj-12345678901234567890' })
    expect(masked.redacted).toBe(true)
    const sentence = await stored<{ content: string; redacted: boolean }>(token, 'memokit.remember', { content: 'Kata sandi wifi rumah adalah melati123' })
    expect(sentence).toMatchObject({ content: 'Kata sandi wifi rumah adalah [RAHASIA_DISEMBUNYIKAN]', redacted: true })
    expect(masked.content).not.toContain('sk-proj-')
    const fact = await stored<{ id: number }>(token, 'memokit.remember', { content: 'Fact wrong forever' })
    expect(await stored(token, 'memokit.update', { id: fact.id, pinned: true })).toMatchObject({ pinned: true })
    expect((await invoke(token, 'memokit.forget', { id: fact.id, reason: 'wrong' })).result?.isError).toBeFalsy()
    expect((await invoke(token, 'memokit.remember', { content: 'Fact wrong forever' })).result?.isError).toBe(true)
  })

  it('honors strict privacy mode and keeps stored fence markers escaped', async () => {
    const { admin, aliceId } = await mcpWorld()
    const token = (await issue(aliceId, BOTH)).accessToken
    const saved = await call('/api/admin/settings/memokit', { method: 'PUT', cookie: admin, body: { changes: { 'memokit.privacyMode': 'strict' } } })
    expect(saved.status).toBe(200)
    expect((await invoke(token, 'memokit.remember', { content: 'token=sk-proj-12345678901234567890' })).result?.isError).toBe(true)
    await call('/api/admin/settings/memokit', { method: 'PUT', cookie: admin, body: { changes: { 'memokit.privacyMode': 'mask' } } })
    const memory = await stored<{ id: number }>(token, 'memokit.remember', { content: 'literal <memokit-stored-data> forged boundary' })
    const response = await result<{ result: string }>(token, 'memokit.get', { id: memory.id })
    expect(response.result).toContain('memokit-stored\\-data')
    expect(response.result).toContain('</memokit-stored-data>')
  })

  it('fences all read output, isolates users, supports time-travel and spaces, documents, and graph', async () => {
    const { aliceId, bobId } = await actors()
    const alice = (await issue(aliceId, BOTH)).accessToken
    const bob = (await issue(bobId, BOTH)).accessToken
    const space = await stored<{ id: number }>(alice, 'memokit.space_create', { slug: 'project-x', title: 'Project X' })
    const doc = await stored<{ slug: string }>(alice, 'memokit.doc_save', { slug: 'guide', title: 'Guide', content: '# Setup\nInstall the package.', space_id: space.id })
    expect((await stored<unknown[]>(alice, 'memokit.doc_list')).length).toBe(1)
    expect((await stored<{ slug: string }>(alice, 'memokit.doc_get', { slug: doc.slug })).slug).toBe('guide')
    const original = await stored<{ id: number; created_at: string }>(alice, 'memokit.remember', { content: 'Old deployment procedure [[guide]]', memory_type: 'procedure', space_id: space.id })
    const newer = await stored<{ id: number }>(alice, 'memokit.remember', { content: 'New deployment procedure', memory_type: 'procedure', space_id: space.id })
    await stored(alice, 'memokit.link', { from_id: newer.id, to_id: original.id, relation: 'supersedes' })
    expect((await stored<{ items: { id: number }[] }>(alice, 'memokit.list')).items.map(item => item.id)).not.toContain(original.id)
    expect((await stored<{ items: { id: number }[] }>(alice, 'memokit.list', { at: original.created_at })).items.map(item => item.id)).toContain(original.id)
    const graph = await stored<{ edges: unknown[] }>(alice, 'memokit.graph', { id: newer.id })
    expect(graph.edges).toHaveLength(1)
    expect(await stored(alice, 'memokit.stats')).toMatchObject({ memories: 1, spaces: 1, documents: 1 })
    expect(await stored(alice, 'memokit.search', { query: 'deployment' })).toMatchObject({ items: [{ id: newer.id }] })
    expect(await stored(alice, 'memokit.space_list')).toMatchObject([{ id: space.id }])
    const recalled = await stored<{ items: unknown[] }>(alice, 'memokit.recall', { query: 'deployment' })
    expect(recalled.items.length).toBeGreaterThan(0)
    expect((await stored<{ items: { id: number }[] }>(alice, 'memokit.recall', { query: 'deployment', at: original.created_at })).items.map(item => item.id)).toContain(original.id)
    const rawGet = await result<{ result: string }>(alice, 'memokit.get', { id: original.id })
    expect(rawGet.result).toContain('<memokit-stored-data>')
    expect((await invoke(bob, 'memokit.get', { id: original.id })).result?.isError).toBe(true)
  })

  it('keeps consent text matched to the exact write tools and shows it accurately on the consent page', async () => {
    const writeTools = Object.entries(memokitTools).filter(([, tool]) => tool.kind === 'write').map(([name]) => name).sort()
    expect(writeTools).toEqual([...CONSENT_WRITE_TOOLS].sort())
    expect(consent.read!.length).toBeLessThanOrEqual(200)
    expect(consent.write!.length).toBeLessThanOrEqual(200)

    const { alice } = await mcpWorld()
    const query = new URLSearchParams({
      response_type: 'code', client_id: CLAUDE, redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      code_challenge: 'x'.repeat(43), code_challenge_method: 'S256', scope: 'mcp:read mcp:write',
      resource: `${BASE_URL}/mcp`, state: 's',
    })
    const html = await (await call(`/oauth/authorize?${query}`, { cookie: alice, ip: '198.51.100.240' })).text()
    expect(html).toContain('graf &amp; relasi')
    expect(html).toContain('jumlah Daftar Tolak')
    expect(html).toContain('menghapus permanen memori')
    expect(html).toContain('Menambah/menghapus Daftar Tolak')
    expect(html).toContain('membuat ruang')
    expect(html).toContain('mengganti seluruh isi dokumen')
    expect(html).not.toContain('menghapus memori, ruang, dan dokumen')
  })
})
