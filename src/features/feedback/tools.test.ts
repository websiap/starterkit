import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { Board, Comment, PostDetail, PostPage, Product } from '@/features/feedback/contract'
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
})
