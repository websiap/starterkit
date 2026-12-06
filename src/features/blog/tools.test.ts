import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { McpScope } from '@/features/mcp/contract'
import { saveMcp } from '@/features/mcp/testing'
import { database } from '@/server/db'
import { callTool, tools, type ToolCaller, type ToolOutcome } from '@/server/tools'
import { UploadTickets } from './agent'
import type { Post } from './contract'
import { MEDIA_MAX_BYTES } from './media/contract'
import { importImage } from './media/import'
import { html, later, PNG } from './testing'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

const BOTH: McpScope[] = ['mcp:read', 'mcp:write']

async function callerOf(cookie: string, scopes: McpScope[] = BOTH): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes }
}
const run = (who: ToolCaller, name: string, args?: unknown) => callTool(tools, database(env), who, name, args)
async function data<T>(who: ToolCaller, name: string, args?: unknown) {
  const outcome = await run(who, name, args)
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`)
  return outcome.data as T
}
const failure = (outcome: ToolOutcome) => (outcome.ok ? null : outcome.code)

async function world() {
  const owner = await bootstrapAdmin()
  const saved = await saveMcp(owner.cookie, { 'mcp.enabled': true, 'mcp.baseUrl': 'https://blog.example.com', 'mcp.allowedClients': ['claude'] })
  expect(saved.status).toBe(200)
  return { admin: owner.cookie, me: await callerOf(owner.cookie) }
}

const upload = (ticket: string, bytes: Uint8Array, headers: Record<string, string> = {}) =>
  exports.default.fetch(new Request(`${ORIGIN}/api/blog-upload`, { method: 'POST', headers: { Authorization: `Bearer ${ticket}`, ...headers }, body: bytes.slice().buffer as ArrayBuffer }))

describe('blog tools (BLOG-13)', () => {
  it('lets an admin’s agent draft, publish, schedule, and unpublish posts; nothing deletes', async () => {
    const { me } = await world()
    const { post: draft } = await data<{ post: Post }>(me, 'blog.postSave', { title: 'Dari agen', body: 'Ditulis lewat MCP.', tags: ['agen'] })
    expect(draft).toMatchObject({ state: 'draft', slug: 'dari-agen', tags: ['agen'] })
    expect((await html('/p/dari-agen')).status).toBe(404)

    const { post: live } = await data<{ post: Post }>(me, 'blog.postPublish', { id: draft.id, updated_at: draft.updated_at })
    expect(live.state).toBe('published')
    expect((await html('/p/dari-agen')).status).toBe(200)

    // An update keeps the fields the agent did not send.
    const { post: edited } = await data<{ post: Post }>(me, 'blog.postSave', { id: live.id, updated_at: live.updated_at, excerpt: 'Ringkas.' })
    expect(edited).toMatchObject({ title: 'Dari agen', body: 'Ditulis lewat MCP.', excerpt: 'Ringkas.', tags: ['agen'], state: 'published' })
    expect(failure(await run(me, 'blog.postSave', { id: live.id, updated_at: live.updated_at, title: 'Basi' }))).toBe('conflict')

    const { post: other } = await data<{ post: Post }>(me, 'blog.postSave', { title: 'Nanti', body: 'Terjadwal.' })
    const { post: scheduled } = await data<{ post: Post }>(me, 'blog.postPublish', { id: other.id, updated_at: other.updated_at, published_at: later(3_600_000) })
    expect(scheduled.state).toBe('scheduled')

    const { post: back } = await data<{ post: Post }>(me, 'blog.postUnpublish', { id: edited.id, updated_at: edited.updated_at })
    expect(back.state).toBe('draft')
    expect((await html('/p/dari-agen')).status).toBe(404)

    expect(await data(me, 'blog.postsList', { state: 'scheduled' })).toMatchObject({ total: 1, items: [{ id: other.id }] })
    expect(await data(me, 'blog.postsList', { tag: 'agen' })).toMatchObject({ total: 1, items: [{ id: draft.id }] })
    const names = [...tools.keys()].filter((name) => name.startsWith('blog.'))
    expect(names.some((name) => /delete|remove|hapus/i.test(name))).toBe(false)
    expect(names).toEqual(expect.arrayContaining(['blog.pageSave', 'blog.categoryCreate', 'blog.settingsGet', 'blog.mediaList']))
  })

  it('saves and publishes pages without touching the menu order, and refuses reserved slugs', async () => {
    const { admin, me } = await world()
    expect(failure(await run(me, 'blog.pageSave', { title: 'Arsip', slug: 'arsip', body: 'x' }))).toBe('invalid_input')
    const created = await (await call('/api/admin/pages', { method: 'POST', cookie: admin, body: { title: 'Tentang', body: 'Lama.', menu_order: 3 } })).json<{ id: number; updated_at: string }>()
    const { page } = await data<{ page: { id: number; updated_at: string; menu_order: number; body: string } }>(me, 'blog.pageSave', { id: created.id, updated_at: created.updated_at, body: 'Baru.' })
    expect(page).toMatchObject({ body: 'Baru.', menu_order: 3 })
    await data(me, 'blog.pagePublish', { id: page.id, updated_at: page.updated_at })
    expect((await html('/tentang')).status).toBe(200)
    const { category } = await data<{ category: { slug: string } }>(me, 'blog.categoryCreate', { name: 'Catatan Agen' })
    expect(category.slug).toBe('catatan-agen')
    expect(await data(me, 'blog.settingsGet')).toMatchObject({ origin: 'https://blog.example.com', settings: { 'blog.layout': 'minimal' } })
  })

  it('refuses members and read-only grants', async () => {
    const { admin, me } = await world()
    const member = await callerOf(await accountSession(admin, 'alice'))
    expect(failure(await run(member, 'blog.postSave', { title: 'X', body: 'Y' }))).toBe('forbidden')
    expect(failure(await run(member, 'blog.postsList'))).toBe('forbidden')
    const readOnly = { ...me, scopes: ['mcp:read'] satisfies McpScope[] }
    expect(failure(await run(readOnly, 'blog.postSave', { title: 'X', body: 'Y' }))).toBe('insufficient_scope')
    expect(failure(await run(readOnly, 'blog.appearanceSet', { 'blog.layout': 'majalah' }))).toBe('insufficient_scope')
    expect(await data(readOnly, 'blog.postsList')).toMatchObject({ total: 0 })
  })
})

describe('agent image upload (BLOG-14)', () => {
  it('stores one image per ticket, once', async () => {
    const { me } = await world()
    const ticket = await data<{ upload_url: string; ticket: string; curl: string }>(me, 'blog.mediaUploadTicket', { alt: 'Logo', file_name: 'logo.png' })
    expect(ticket.upload_url).toBe('https://blog.example.com/api/blog-upload')
    expect(ticket.curl).toContain(`Bearer ${ticket.ticket}`)
    const first = await upload(ticket.ticket, PNG)
    expect(first.status).toBe(201)
    const { id, url } = await first.json<{ id: number; url: string }>()
    expect(url).toBe(`/media/${id}`)
    expect(await data(me, 'blog.mediaList')).toMatchObject({ total: 1, items: [{ id, alt: 'Logo', fileName: 'logo.png' }] })
    expect((await upload(ticket.ticket, PNG)).status).toBe(401)
    expect((await upload('0'.repeat(64), PNG)).status).toBe(401)
    expect(await data(me, 'blog.mediaList')).toMatchObject({ total: 1 })
  })

  it('refuses a ticket whose account is no longer an admin, a body over 5 MB, and bytes that are not an image', async () => {
    const { admin } = await world()
    const editorCookie = await accountSession(admin, 'editor', 'admin')
    const editor = await callerOf(editorCookie)
    const { ticket } = await data<{ ticket: string }>(editor, 'blog.mediaUploadTicket', { alt: '' })
    const users = await (await call('/api/admin/users', { cookie: admin })).json<{ items: { id: number; username: string }[] }>()
    const editorId = users.items.find((user) => user.username === 'editor')!.id
    expect((await call(`/api/admin/users/${editorId}`, { method: 'PUT', cookie: admin, body: { role: 'member' } })).ok).toBe(true)
    expect((await upload(ticket, PNG)).status).toBe(401)

    const me = await callerOf(admin)
    const big = await data<{ ticket: string }>(me, 'blog.mediaUploadTicket', { alt: '' })
    expect((await upload(big.ticket, new Uint8Array(MEDIA_MAX_BYTES + 1))).status).toBe(413)
    const text = await data<{ ticket: string }>(me, 'blog.mediaUploadTicket', { alt: '' })
    expect((await upload(text.ticket, new TextEncoder().encode('bukan gambar'))).status).toBe(415)
    expect(await data(me, 'blog.mediaList')).toMatchObject({ total: 0 })
  })

  it('expires tickets and holds at most 10 per account', async () => {
    const tickets = new UploadTickets(1000, 10)
    const { ticket } = (await tickets.issue(1, '', 'a.png', 0))!
    expect(await tickets.redeem(ticket, 1001)).toBeNull()
    for (let n = 0; n < 10; n++) expect(await tickets.issue(2, '', 'a.png', 0)).not.toBeNull()
    expect(await tickets.issue(2, '', 'a.png', 0)).toBeNull()
    expect(await tickets.issue(3, '', 'a.png', 0)).not.toBeNull()
  })
})

describe('URL import (BLOG-15)', () => {
  const site = (routes: Record<string, () => Response>) => async (url: string) => (routes[url] ?? (() => new Response('', { status: 404 })))()
  const png = () => new Response(PNG, { headers: { 'Content-Type': 'image/png' } })

  it('imports an https image through at most 3 https redirects', async () => {
    const { me } = await world()
    const hop = (to: string) => () => new Response(null, { status: 302, headers: { Location: to } })
    const fetcher = site({ 'https://a.test/1': hop('https://a.test/2'), 'https://a.test/2': hop('/3'), 'https://a.test/3': hop('https://b.test/foto.png'), 'https://b.test/foto.png': png })
    const result = await importImage(env, 'https://a.test/1', 'Foto', me.user.id, fetcher)
    expect(result).toMatchObject({ item: { fileName: 'foto.png', alt: 'Foto', contentType: 'image/png' } })
    const tooMany = site({ 'https://a.test/1': hop('https://a.test/2'), 'https://a.test/2': hop('https://a.test/3'), 'https://a.test/3': hop('https://a.test/4'), 'https://a.test/4': hop('https://b.test/foto.png'), 'https://b.test/foto.png': png })
    expect(await importImage(env, 'https://a.test/1', '', me.user.id, tooMany)).toMatchObject({ error: expect.stringContaining('pengalihan') })
  })

  it('refuses http, a redirect to http, a file over 5 MB, and bytes that are not an allowed image', async () => {
    const { me } = await world()
    const id = me.user.id
    expect(failure(await run(me, 'blog.mediaImport', { url: 'http://a.test/foto.png', alt: '' }))).toBe('import_failed')
    const toHttp = site({ 'https://a.test/x': () => new Response(null, { status: 301, headers: { Location: 'http://a.test/foto.png' } }) })
    expect(await importImage(env, 'https://a.test/x', '', id, toHttp)).toMatchObject({ error: expect.stringContaining('https') })
    const declared = site({ 'https://a.test/big': () => new Response(PNG, { headers: { 'Content-Length': String(MEDIA_MAX_BYTES + 1) } }) })
    expect(await importImage(env, 'https://a.test/big', '', id, declared)).toMatchObject({ error: expect.stringContaining('5 MB') })
    const streamed = site({ 'https://a.test/big': () => new Response(new Uint8Array(MEDIA_MAX_BYTES + 10)) })
    expect(await importImage(env, 'https://a.test/big', '', id, streamed)).toMatchObject({ error: expect.stringContaining('5 MB') })
    const html = site({ 'https://a.test/page': () => new Response('<html></html>') })
    expect(await importImage(env, 'https://a.test/page', '', id, html)).toMatchObject({ error: expect.any(String) })
    expect(await data(me, 'blog.mediaList')).toMatchObject({ total: 0 })
  })
})

describe('appearance (BLOG-16)', () => {
  it('changes the layout preset and refuses any other setting key', async () => {
    const { me } = await world()
    expect(await data(me, 'blog.appearanceSet', { 'blog.layout': 'majalah', 'blog.accent': 'merah' })).toMatchObject({ settings: { 'blog.layout': 'majalah', 'blog.accent': 'merah' } })
    expect(await (await html('/')).text()).toContain('layout-majalah accent-merah')
    expect(failure(await run(me, 'blog.appearanceSet', { 'blog.postsPerPage': 5 }))).toBe('invalid_input')
    expect(failure(await run(me, 'blog.appearanceSet', { 'site.title': 'Lain' }))).toBe('invalid_input')
    expect(failure(await run(me, 'blog.appearanceSet', { 'blog.layout': 'aneh' }))).toBe('invalid_input')
    expect(failure(await run(me, 'blog.appearanceSet', {}))).toBe('invalid_input')
    expect(await data(me, 'blog.settingsGet')).toMatchObject({ settings: { 'blog.layout': 'majalah' } })
  })
})
