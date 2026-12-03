import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { Article, Board, ChangelogEntry, Comment, HelpHit, PostDetail, PostPage, Product } from '@/features/feedback/contract'
import { database } from '@/server/db'
import { callTool, tools, type ToolCaller } from '@/server/tools'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

async function callerOf(cookie: string): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes: ['mcp:read', 'mcp:write'] }
}
const run = (who: ToolCaller, name: string, args?: unknown) => callTool(tools, database(env), who, name, args)
async function data<T>(who: ToolCaller, name: string, args?: unknown) {
  const outcome = await run(who, name, args)
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`)
  return outcome.data as T
}

describe('feedback tools', () => {
  it('lets a team member list, create, update, merge, and comment through MCP; only admins create boards', async () => {
    const admin = await bootstrapAdmin()
    await call('/api/admin/feedback/products', { method: 'POST', cookie: admin.cookie, body: { name: 'Kasir Pintar', slug: 'kasir-pintar' } })
    const member = await callerOf(await accountSession(admin.cookie, 'sari'))
    const owner = await callerOf(admin.cookie)

    expect(await data(member, 'feedback.list_products', {})).toMatchObject({ items: [{ slug: 'kasir-pintar', portal_path: '/p/kasir-pintar' }] })
    const { items: boards } = await data<{ items: Board[] }>(member, 'feedback.list_boards', { product: 'kasir-pintar' })
    const first = await data<PostDetail>(member, 'feedback.create_post', { product: 'kasir-pintar', board_id: boards[0]!.id, title: 'Ekspor laporan ke Excel', body: 'Per bulan' })
    expect(first).toMatchObject({ source: 'mcp', vote_count: 0, author: { kind: 'staff', name: 'sari' } })
    const second = await data<PostDetail>(member, 'feedback.create_post', { product: 'kasir-pintar', board_id: boards[0]!.id, title: 'Laporan bisa diunduh xlsx' })

    expect(await data(member, 'feedback.update_post', { product: 'kasir-pintar', id: first.id, status: 'planned', board_id: boards[1]!.id })).toMatchObject({ status: 'planned', board_id: boards[1]!.id })
    expect((await data<PostDetail>(member, 'feedback.merge_posts', { product: 'kasir-pintar', duplicate_id: second.id, target_id: first.id })).merged).toHaveLength(1)
    const note = await data<Comment>(member, 'feedback.add_comment', { product: 'kasir-pintar', id: first.id, body: 'Cek dengan tim data', internal: true })
    expect(note.internal).toBe(true)
    const page = await data<PostPage>(member, 'feedback.list_posts', { product: 'kasir-pintar', status: 'planned', search: 'excel' })
    expect(page.posts.map(post => post.id)).toEqual([first.id])
    expect((await data<PostDetail>(member, 'feedback.get_post', { product: 'kasir-pintar', id: first.id })).comments).toHaveLength(1)

    expect(await run(member, 'feedback.get_post', { product: 'tidak-ada', id: first.id })).toMatchObject({ ok: false, code: 'not_found' })
    expect(await run(member, 'feedback.update_post', { product: 'kasir-pintar', id: first.id, status: 'selesai' })).toMatchObject({ ok: false })
    expect((await run(member, 'feedback.create_board', { product: 'kasir-pintar', name: 'Internal' })).ok).toBe(false)
    expect(await data(owner, 'feedback.create_board', { product: 'kasir-pintar', name: 'Internal', is_public: false })).toMatchObject({ name: 'Internal', is_public: false })
    expect((await (await call('/api/feedback/products', { cookie: admin.cookie })).json<Product[]>()).length).toBe(1)
  })

  it('writes, finds, and edits help articles; drafts and publishes changelog entries (publishing admins only)', async () => {
    const admin = await bootstrapAdmin()
    const product = await (await call('/api/admin/feedback/products', { method: 'POST', cookie: admin.cookie, body: { name: 'Kasir Pintar', slug: 'kasir-pintar' } })).json<Product>()
    const member = await callerOf(await accountSession(admin.cookie, 'sari'))
    const owner = await callerOf(admin.cookie)
    const { collections } = await (await call(`/api/feedback/help?productId=${product.id}`, { cookie: admin.cookie })).json<{ collections: { id: number }[] }>()

    const article = await data<Article>(member, 'feedback.create_article', { product: 'kasir-pintar', collection_id: collections[0]!.id, title: 'Menghubungkan printer', body: '## USB\nColokkan kabel printer.' })
    expect(article).toMatchObject({ status: 'draft', ai_allowed: true })
    // The team's search sees drafts.
    expect((await data<{ hits: HelpHit[] }>(member, 'feedback.search_help', { product: 'kasir-pintar', query: 'kabel printer' })).hits.map(hit => hit.article_id)).toEqual([article.id])
    const updated = await data<Article>(member, 'feedback.update_article', { product: 'kasir-pintar', id: article.id, status: 'published' })
    expect(updated).toMatchObject({ status: 'published', title: 'Menghubungkan printer', body: '## USB\nColokkan kabel printer.' })
    expect((await data<Article>(member, 'feedback.get_article', { product: 'kasir-pintar', id: article.id })).published_at).not.toBeNull()
    expect(await run(member, 'feedback.update_article', { product: 'kasir-pintar', id: article.id, title: 'x' })).toMatchObject({ ok: false, code: 'invalid' })

    const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie: admin.cookie })).json<Board[]>()
    const post = await data<PostDetail>(member, 'feedback.create_post', { product: 'kasir-pintar', board_id: boards[0]!.id, title: 'Printer Bluetooth' })
    const draft = await data<ChangelogEntry>(member, 'feedback.draft_changelog', { product: 'kasir-pintar', title: 'Printer Bluetooth', version: 'Versi 2.15', post_ids: [post.id] })
    const replaced = await data<ChangelogEntry>(member, 'feedback.draft_changelog', { product: 'kasir-pintar', id: draft.id, title: 'Cetak lewat Bluetooth', post_ids: [post.id] })
    expect(replaced).toMatchObject({ id: draft.id, title: 'Cetak lewat Bluetooth', status: 'draft' })
    expect((await run(member, 'feedback.publish_changelog', { product: 'kasir-pintar', id: draft.id })).ok).toBe(false)
    const published = await data<ChangelogEntry>(owner, 'feedback.publish_changelog', { product: 'kasir-pintar', id: draft.id })
    expect(published.posts[0]).toMatchObject({ id: post.id, status: 'done' })
    expect(await run(member, 'feedback.draft_changelog', { product: 'kasir-pintar', id: draft.id, title: 'Ubah' })).toMatchObject({ ok: false, code: 'forbidden' })
    expect((await data<{ items: ChangelogEntry[] }>(member, 'feedback.list_changelog', { product: 'kasir-pintar' })).items).toHaveLength(1)
  })

  it('lists and reads support conversations of one product', async () => {
    const admin = await bootstrapAdmin()
    const create = async (slug: string) => (await call('/api/admin/feedback/products', { method: 'POST', cookie: admin.cookie, body: { name: slug, slug } })).json<Product>()
    await create('kasir-pintar')
    await create('restoku')
    const member = await callerOf(await accountSession(admin.cookie, 'sari'))
    const visitorToken = 'tool-visitor'.padEnd(43, 'q')
    const started = await (await call('/api/feedback/v/kasir-pintar/conversations', { method: 'POST', headers: { 'X-Feedback-Visitor': visitorToken },
      body: { body: 'Printer tidak terdeteksi', clientId: 'tool-client-000001' } })).json<{ conversation: { id: number } }>()
    const page = await data<{ items: { id: number; subject: string }[] }>(member, 'feedback.list_conversations', { product: 'kasir-pintar' })
    expect(page.items.map(item => item.id)).toEqual([started.conversation.id])
    expect((await data<{ items: unknown[] }>(member, 'feedback.list_conversations', { product: 'kasir-pintar', filter: 'closed' })).items).toEqual([])
    const thread = await data<{ status: string; messages: { role: string; body: string }[] }>(member, 'feedback.get_conversation', { product: 'kasir-pintar', id: started.conversation.id })
    expect(thread.status).toBe('open')
    expect(thread.messages[0]).toMatchObject({ role: 'visitor', body: 'Printer tidak terdeteksi' })
    expect(await run(member, 'feedback.get_conversation', { product: 'restoku', id: started.conversation.id })).toMatchObject({ ok: false, code: 'not_found' })
    expect(await run(member, 'feedback.list_conversations', { product: 'kasir-pintar', filter: 'semua' })).toMatchObject({ ok: false })
  })
})
