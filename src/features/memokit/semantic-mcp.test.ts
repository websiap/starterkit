import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, call, ORIGIN } from '../../../tests/helpers'
import { BASE_URL, CLAUDE, issue, latestUserId, mcpWorld } from '../mcp/testing'
import type { McpScope } from '../mcp/contract'
import memokitTools, { consent, CONSENT_WRITE_TOOLS } from './tools'

type RpcReply = { result?: { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: unknown; tools?: { name: string; description?: string }[] }; error?: unknown }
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

  it('prevents MCP writes from setting author_kind to human', async () => {
    const { alice, aliceId } = await mcpWorld()
    const token = (await issue(aliceId, BOTH)).accessToken

    const defaultSaved = await stored<{ id: number; author_kind: string }>(token, 'memokit.remember', { content: 'Saved without author_kind' })
    expect(defaultSaved.author_kind).toBe('agent')

    const explicitAgent = await stored<{ id: number; author_kind: string }>(token, 'memokit.remember', { content: 'Saved as agent', author_kind: 'agent' })
    expect(explicitAgent.author_kind).toBe('agent')

    const forgedRemember = await invoke(token, 'memokit.remember', { content: 'Forged human memory', author_kind: 'human' })
    expect(forgedRemember.result?.isError).toBe(true)

    const humanRes = await call('/api/memokit/memories', { method: 'POST', cookie: alice, body: { content: 'Written by human' } })
    expect(humanRes.status).toBe(201)
    const humanMemory = await humanRes.json<{ id: number; author_kind: string }>()
    expect(humanMemory.author_kind).toBe('human')

    const forgedUpdate = await invoke(token, 'memokit.update', { id: humanMemory.id, author_kind: 'human' })
    expect(forgedUpdate.result?.isError).toBe(true)

    const preserved = await stored<{ author_kind: string; pinned: boolean }>(token, 'memokit.update', { id: humanMemory.id, pinned: true })
    expect(preserved).toMatchObject({ author_kind: 'human', pinned: true })

    const updatedToAgent = await stored<{ author_kind: string }>(token, 'memokit.update', { id: humanMemory.id, author_kind: 'agent' })
    expect(updatedToAgent.author_kind).toBe('agent')
  })

  it('requires matching content on memokit.tombstone_remove while keeping web removal by id', async () => {
    const { admin, alice, aliceId, bobId } = await actors()
    const aliceToken = (await issue(aliceId, BOTH)).accessToken
    const bobToken = (await issue(bobId, BOTH)).accessToken

    const first = await stored<{ id: number }>(aliceToken, 'memokit.remember', { content: 'Ｆakta Keliru!' })
    const forgot = await stored<{ deleted: boolean; tombstone_id: number }>(aliceToken, 'memokit.forget', { id: first.id, reason: 'wrong' })
    expect(forgot.tombstone_id).toBeGreaterThan(0)

    const idOnly = await invoke(aliceToken, 'memokit.tombstone_remove', { id: forgot.tombstone_id })
    expect(idOnly.result?.isError).toBe(true)

    const wrongText = await invoke(aliceToken, 'memokit.tombstone_remove', { id: forgot.tombstone_id, content: 'Different text' })
    const missingId = await invoke(aliceToken, 'memokit.tombstone_remove', { id: 999999, content: 'fakta keliru.' })
    expect(wrongText.result?.isError).toBe(true)
    expect(missingId.result?.isError).toBe(true)
    expect(wrongText.result?.content[0]?.text).toBe(missingId.result?.content[0]?.text)

    const otherUser = await invoke(bobToken, 'memokit.tombstone_remove', { id: forgot.tombstone_id, content: 'fakta keliru.' })
    expect(otherUser.result?.isError).toBe(true)
    expect(otherUser.result?.content[0]?.text).toBe(missingId.result?.content[0]?.text)

    const secretText = 'Kata sandi gerbang adalah mawar42'
    const secretMemory = await stored<{ id: number; redacted: boolean }>(aliceToken, 'memokit.remember', { content: secretText })
    expect(secretMemory.redacted).toBe(true)
    const secretForgot = await stored<{ deleted: boolean; tombstone_id: number }>(aliceToken, 'memokit.forget', { id: secretMemory.id, reason: 'wrong' })

    const mismatch = await invoke(aliceToken, 'memokit.tombstone_remove', { id: forgot.tombstone_id, content: secretText })
    expect(mismatch.result?.isError).toBe(true)
    expect(mismatch.result?.content[0]?.text).toBe(missingId.result?.content[0]?.text)

    const removedNormalized = await stored<{ deleted: boolean }>(aliceToken, 'memokit.tombstone_remove', { id: forgot.tombstone_id, content: '  fakta   keliru. ' })
    expect(removedNormalized).toEqual({ deleted: true })
    expect((await invoke(aliceToken, 'memokit.remember', { content: 'fakta keliru' })).result?.isError).toBeFalsy()

    await call('/api/admin/settings/memokit', { method: 'PUT', cookie: admin, body: { changes: { 'memokit.privacyMode': 'strict' } } })
    const strictBlocked = await invoke(aliceToken, 'memokit.tombstone_remove', { id: secretForgot.tombstone_id, content: secretText })
    expect(strictBlocked.result?.isError).toBe(true)
    await call('/api/admin/settings/memokit', { method: 'PUT', cookie: admin, body: { changes: { 'memokit.privacyMode': 'mask' } } })

    const removedSecret = await stored<{ deleted: boolean }>(aliceToken, 'memokit.tombstone_remove', { id: secretForgot.tombstone_id, content: secretText })
    expect(removedSecret).toEqual({ deleted: true })

    // Web screen continues removing by id alone.
    const webMemory = await stored<{ id: number }>(aliceToken, 'memokit.remember', { content: 'Removed from screen' })
    const webForgot = await stored<{ deleted: boolean; tombstone_id: number }>(aliceToken, 'memokit.forget', { id: webMemory.id, reason: 'wrong' })
    const webDelete = await call(`/api/memokit/tombstones/${webForgot.tombstone_id}`, { method: 'DELETE', cookie: alice })
    expect(webDelete.status).toBe(200)
  })

  it('describes tool side effects and filters accurately', async () => {
    const { aliceId } = await mcpWorld()
    const token = (await issue(aliceId, BOTH)).accessToken
    const listing = await exports.default.fetch(request(token, rpc(1, 'tools/list'))).then(response => response.json<RpcReply>())
    const byName = new Map((listing.result?.tools ?? []).map(tool => [tool.name, tool.description]))

    expect(byName.get('memokit.get')).toMatch(/access_count/i)
    expect(byName.get('memokit.list')).toMatch(/query|keyword/i)
    expect(byName.get('memokit.stats')).toMatch(/active/i)
    expect(byName.get('memokit.graph')).toMatch(/does not include document backlinks/i)
    expect(byName.get('memokit.tombstone_remove')).toMatch(/content/i)
    expect(byName.get('memokit.forget')).toMatch(/active|supersed/i)
    expect(byName.get('memokit.space_create')).toMatch(/redacted|privacy/i)
    expect(byName.get('memokit.doc_save')).toMatch(/space_id/i)
    expect(byName.get('memokit.link')).toMatch(/already superseded/i)
    expect(byName.get('memokit.remember')).toMatch(/author_kind|agent/i)
    expect(byName.get('memokit.update')).toMatch(/author_kind|agent/i)

    // memokit.get still records access at most once per day as decided in SPEC.md.
    const saved = await stored<{ id: number; access_count: number }>(token, 'memokit.remember', { content: 'Track access once a day' })
    expect(saved.access_count).toBe(0)
    expect((await stored<{ access_count: number }>(token, 'memokit.get', { id: saved.id })).access_count).toBe(1)
    expect((await stored<{ access_count: number }>(token, 'memokit.get', { id: saved.id })).access_count).toBe(1)
  })
})
