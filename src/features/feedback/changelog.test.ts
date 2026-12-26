import { describe, expect, it } from 'vitest'
import type { Board, ChangelogEntry, PostDetail, Product } from '@/features/feedback/contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

async function setup() {
  const { cookie } = await bootstrapAdmin()
  const create = async (name: string, slug: string) => (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name, slug } })).json<Product>()
  const product = await create('Kasir Belugro', 'kasir-belugro')
  const other = await create('Tumpiru', 'tumpiru')
  const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie })).json<Board[]>()
  const post = async (productId: number, boardId: number, title: string) =>
    (await call('/api/feedback/posts', { method: 'POST', cookie, body: { productId, boardId, title } })).json<PostDetail>()
  return { cookie, product, other, boards, post }
}

describe('changelog', () => {
  it('lets members draft, only admins publish; publishing can mark the linked posts Selesai', async () => {
    const { cookie, product, other, boards, post } = await setup()
    const member = await accountSession(cookie, 'alice')
    const one = await post(product.id, boards[0]!.id, 'Retur barang kembali ke stok')
    const two = await post(product.id, boards[1]!.id, 'Stok minus setelah retur')
    const otherBoards = await (await call(`/api/feedback/boards?productId=${other.id}`, { cookie })).json<Board[]>()
    const foreign = await post(other.id, otherBoards[0]!.id, 'Milik produk lain')

    const draft = (body: object) => call('/api/feedback/changelog', { method: 'POST', cookie: member, body: { productId: product.id, title: 'Retur lebih rapi', version: 'Versi 2.14', ...body } })
    expect((await draft({ postIds: [one.id, foreign.id] })).status).toBe(400)
    const created = await (await draft({ postIds: [one.id, two.id], body: 'Retur sekarang **menambah** stok.' })).json<ChangelogEntry>()
    expect(created).toMatchObject({ slug: 'retur-lebih-rapi', status: 'draft', version: 'Versi 2.14', author: 'alice', published_at: null })
    expect(created.posts.map(item => item.id).sort()).toEqual([one.id, two.id].sort())

    // Drafts stay off the portal.
    expect((await call('/p/kasir-belugro/rilis')).status).toBe(200)
    expect(await (await call('/p/kasir-belugro/rilis')).text()).not.toContain('Retur lebih rapi')
    expect((await call('/p/kasir-belugro/rilis/retur-lebih-rapi')).status).toBe(404)

    const publish = (who: string, body: object) => call(`/api/admin/feedback/changelog/${created.id}/publish`, { method: 'POST', cookie: who, body: { productId: product.id, ...body } })
    expect((await publish(member, { markDone: true })).status).toBe(403)
    expect((await call(`/api/admin/feedback/changelog/${created.id}/publish`, { method: 'POST', cookie, body: { productId: other.id, markDone: true } })).status).toBe(404)
    const published = await (await publish(cookie, { markDone: true })).json<ChangelogEntry>()
    expect(published.status).toBe('published')
    expect(published.posts.every(item => item.status === 'done')).toBe(true)
    expect((await publish(cookie, { markDone: true })).status).toBe(409)

    // A published entry: members can no longer change or delete it; admins can.
    const save = (who: string) => call(`/api/feedback/changelog/${created.id}`, { method: 'PUT', cookie: who, body: { productId: product.id, title: 'Retur lebih rapi', body: 'Retur sekarang **menambah** stok.', postIds: [one.id] } })
    expect((await save(member)).status).toBe(403)
    expect((await call(`/api/feedback/changelog/${created.id}?productId=${product.id}`, { method: 'DELETE', cookie: member })).status).toBe(403)
    expect((await (await save(cookie)).json<ChangelogEntry>()).posts.map(item => item.id)).toEqual([one.id])

    const page = await (await call('/p/kasir-belugro/rilis')).text()
    expect(page).toContain('Retur lebih rapi')
    expect(page).toContain('<strong>menambah</strong>')
    expect((await call('/p/kasir-belugro/rilis/retur-lebih-rapi')).status).toBe(200)
    expect((await call('/p/tumpiru/rilis/retur-lebih-rapi')).status).toBe(404)
  })

  it('publishes without touching posts when asked, and a deleted post leaves the entry', async () => {
    const { cookie, product, boards, post } = await setup()
    const one = await post(product.id, boards[0]!.id, 'Mode gelap')
    const created = await (await call('/api/feedback/changelog', { method: 'POST', cookie, body: { productId: product.id, title: 'Tampilan baru', postIds: [one.id] } })).json<ChangelogEntry>()
    const published = await (await call(`/api/admin/feedback/changelog/${created.id}/publish`, { method: 'POST', cookie, body: { productId: product.id, markDone: false } })).json<ChangelogEntry>()
    expect(published.posts[0]!.status).toBe('review')
    await call(`/api/feedback/posts/${one.id}?productId=${product.id}`, { method: 'DELETE', cookie })
    const entry = await (await call(`/api/feedback/changelog/${created.id}?productId=${product.id}`, { cookie })).json<ChangelogEntry>()
    expect(entry.posts).toEqual([])
  })
})
