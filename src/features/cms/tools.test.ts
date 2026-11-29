// CMS tools through the real registry, Worker helper, and Durable Object (Phase 4, CMS-08). Callers come from real MCP
// grants (`issue` + `mcpAuthenticate`), so scopes, roles, and revocation are the ones a client gets.
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Entry } from '@/features/cms/entries/contract'
import type { Template } from '@/features/cms/templates/contract'
import type { McpScope } from '@/features/mcp/contract'
import { authenticate, issue, mcpWorld } from '@/features/mcp/testing'
import { database } from '@/server/db'
import { callTool, consentLines, denial, tools, type ToolCaller } from '@/server/tools'
import { ORIGIN, call } from '../../../tests/helpers'

const BOTH: McpScope[] = ['mcp:read', 'mcp:write']

async function callerOf(userId: number, scopes: McpScope[] = BOTH): Promise<ToolCaller & { token: string }> {
  const issued = await issue(userId, scopes)
  const auth = await authenticate(issued.accessToken)
  if (!auth.ok) throw new Error(`authenticate failed: ${auth.reason}`)
  return { user: auth.user, grantId: auth.grantId, scopes: auth.scopes, token: issued.accessToken }
}
const run = (who: ToolCaller, name: string, args?: unknown) => callTool(tools, database(env), who, name, args)
async function data<T>(who: ToolCaller, name: string, args?: unknown) {
  const outcome = await run(who, name, args)
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`)
  return outcome.data as T
}
/** One JSON-RPC request to /mcp with a bearer token, as a server-side client sends it. */
const mcp = (token: string, body: unknown) => exports.default.fetch(new Request(`${ORIGIN}/mcp`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25', Authorization: `Bearer ${token}` },
  body: JSON.stringify(body),
}))
const cmsTools = () => [...tools.values()].filter(tool => tool.id.startsWith('cms.'))

describe('the CMS tool boundary', () => {
  it('offers only reads and draft saves, all for administrators', () => {
    expect(cmsTools().every(tool => tool.access === 'admin')).toBe(true)
    expect(cmsTools().filter(tool => tool.kind === 'write').map(tool => tool.id)).toEqual(['cms.entries_create', 'cms.entries_save_draft', 'cms.migrations_save_draft', 'cms.templates_save_draft'])
    // Nothing that publishes, restores, deletes, activates, binds, or touches media.
    expect(cmsTools().filter(tool => /publish|restore|delete|activate|binding_|bindings_(create|delete)|media|setting|user/.test(tool.id))).toEqual([])
  })

  it('describes its access on the consent page to administrators only', () => {
    const texts = (role: 'admin' | 'member') => consentLines(tools, BOTH, role).map(line => line.text)
    expect(texts('admin')).toEqual(expect.arrayContaining([expect.stringContaining('Membaca isi situs'), expect.stringContaining('Menerbitkan dan mengaktifkan tetap hanya lewat admin')]))
    expect(texts('member').join(' ')).not.toMatch(/isi situs|draf entri/)
  })

  it('saves drafts through MCP without changing the live site', async () => {
    const { admin, adminId } = await mcpWorld()
    const me = await callerOf(adminId)
    expect((await data<{ items: { id: string }[] }>(me, 'cms.types_list')).items.map(type => type.id)).toContain('artikel')
    expect(await data(me, 'cms.types_get', { id: 'artikel' })).toMatchObject({ id: 'artikel', definition: { titleField: 'judul' } })
    expect((await data<{ dryRun: { changes: unknown[] } }>(me, 'cms.types_dry_run', { definition: (await data<{ definition: object }>(me, 'cms.types_get', { id: 'artikel' })).definition })).dryRun.changes).toEqual([])
    expect(await run(me, 'cms.types_dry_run', { definition: { formatVersion: 1 } })).toMatchObject({ ok: false, code: 'invalid_definition' })

    // An article published in the browser, then a draft saved through MCP: the public page keeps the published text.
    const created = await (await call('/api/admin/types/artikel/entries', { method: 'POST', cookie: admin, body: { slug: 'kabar', parent: null, data: { judul: 'Kabar terbit', isi: 'Isi terbit' } } })).json<Entry>()
    await call(`/api/admin/entries/${created.id}/publish`, { method: 'POST', cookie: admin, body: { expectedRevision: created.revision } })
    const read = await data<Entry>(me, 'cms.entries_get', { id: created.id })
    expect((await data<{ items: unknown[]; total: number }>(me, 'cms.entries_list', { type: 'artikel', status: 'published' })).total).toBe(1)
    const saved = await data<Entry>(me, 'cms.entries_save_draft', { id: created.id, expectedRevision: read.revision, slug: 'kabar', parent: null, data: { judul: 'Kabar dari agen', isi: 'Isi draf' } })
    expect(saved).toEqual({ id: created.id, type: 'artikel', status: 'changed', revision: read.revision + 1 })
    const page = await (await call('/posts/kabar')).text()
    expect(page).toContain('Kabar terbit')
    expect(page).not.toContain('Kabar dari agen')

    // A new entry is a draft only, and invalid input reports the fields.
    const fresh = await data<Entry>(me, 'cms.entries_create', { type: 'artikel', data: { judul: 'Draf agen', isi: 'x' } })
    expect(fresh).toMatchObject({ status: 'draft', revision: 1 })
    expect((await call('/posts/draf-agen')).status).toBe(404)
    expect(await run(me, 'cms.entries_create', { type: 'artikel', data: { isi: 'x' } })).toMatchObject({ ok: false, code: 'invalid_entry', message: expect.stringContaining('judul') })

    // A stale expectedRevision is a conflict and stores nothing.
    expect(await run(me, 'cms.entries_save_draft', { id: created.id, expectedRevision: read.revision, data: { judul: 'Basi', isi: 'x' } })).toMatchObject({ ok: false, code: 'conflict' })
    expect((await data<Entry>(me, 'cms.entries_get', { id: created.id })).revision).toBe(saved.revision)

    // A template draft leaves the published layout on the public page.
    const template = await data<Template>(me, 'cms.templates_get', { id: 'artikel-detail' })
    const layout = { type: 'section', children: [{ type: 'heading', props: { level: 2 }, bind: { text: 'entry.judul' } }] }
    const document = { formatVersion: 1, id: 'artikel-detail', source: { type: 'artikel', view: 'detail' }, layout }
    expect(await data(me, 'cms.templates_save_draft', { id: 'artikel-detail', expectedRevision: template.revision, document })).toEqual({ id: 'artikel-detail', status: 'changed', revision: 2, publishedRevision: 1 })
    expect(await (await call('/posts/kabar')).text()).toContain('<h1 class="cms-heading level-1">Kabar terbit</h1>')
    expect(await run(me, 'cms.templates_save_draft', { id: 'artikel-detail', expectedRevision: 1, document })).toMatchObject({ ok: false, code: 'conflict' })
    expect(await run(me, 'cms.templates_save_draft', { id: 'artikel-detail', expectedRevision: 2, document: { ...document, layout: { type: 'script' } } })).toMatchObject({ ok: false, code: 'invalid_template' })
    expect((await data<{ items: { pattern: string }[] }>(me, 'cms.bindings_list')).items.map(binding => binding.pattern)).toContain('/posts/:slug')
  })

  it('refuses a read-only grant, a member, and a revoked connection', async () => {
    const { adminId, aliceId } = await mcpWorld()
    const readOnly = await callerOf(adminId, ['mcp:read'])
    expect((await run(readOnly, 'cms.types_list')).ok).toBe(true)
    expect(await run(readOnly, 'cms.entries_create', { type: 'artikel', data: { judul: 'X', isi: 'x' } })).toMatchObject({ ok: false, code: 'insufficient_scope' })

    // A member's grant lists no CMS tool, and calling one is forbidden.
    const member = await callerOf(aliceId)
    expect(cmsTools().filter(tool => denial(tool, member) === null)).toEqual([])
    expect(await run(member, 'cms.types_list')).toMatchObject({ ok: false, code: 'forbidden' })

    // Over the real /mcp endpoint: the admin's grant lists the CMS tools, the member's lists none.
    const admin = await callerOf(adminId)
    const listed = async (token: string) => (await (await mcp(token, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).json<{ result: { tools: { name: string }[] } }>()).result.tools.map(tool => tool.name)
    expect(await listed(admin.token)).toEqual(expect.arrayContaining(cmsTools().map(tool => tool.id)))
    expect((await listed(member.token)).filter(name => name.startsWith('cms.'))).toEqual([])

    // Revoking the connection (as the user does at /app/mcp) stops its token.
    expect(await database(env).mcpRevokeConnection(adminId, admin.grantId)).toBe(true)
    expect(await authenticate(admin.token)).toMatchObject({ ok: false })
    expect((await mcp(admin.token, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'cms.types_list', arguments: {} } })).status).toBe(401)
  })
})
