import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Board, Comment, PostDetail, PostPage, Product, SimilarPost } from '@/features/feedback/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))

let tokens = 0
/** A fresh visitor token (43 base64url characters), as a browser makes it. */
const token = () => `t${String(++tokens).padStart(4, '0')}`.padEnd(43, 'x')

async function setup(slug = 'kasir-belugro') {
  const { cookie } = await bootstrapAdmin()
  const product = await (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: slug, slug } })).json<Product>()
  const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie })).json<Board[]>()
  return { cookie, product, board: boards[0]!, boards }
}

/** Calls a visitor route of `slug` with a visitor token. */
const visitor = (slug: string, visitorToken: string | null, path: string, options: { method?: string; body?: unknown; ip?: string } = {}) =>
  call(`/api/feedback/v/${slug}${path}`, { ...options, headers: visitorToken ? { 'X-Feedback-Visitor': visitorToken } : {} })

async function post(slug: string, visitorToken: string, boardId: number, title: string, body = '') {
  const response = await visitor(slug, visitorToken, '/posts', { method: 'POST', body: { boardId, title, body } })
  expect(response.status).toBe(201)
  return response.json<PostDetail>()
}
const vote = (slug: string, visitorToken: string, id: number) => visitor(slug, visitorToken, `/posts/${id}/vote`, { method: 'POST' })
const detail = async (slug: string, visitorToken: string | null, id: number) => (await visitor(slug, visitorToken, `/posts/${id}`)).json<PostDetail>()

describe('posts and votes', () => {
  it('lets a guest post (voting for it), another find it as similar and vote; staff post without a vote', async () => {
    const { cookie, product, board } = await setup()
    const a = token(), b = token()
    const created = await post('kasir-belugro', a, board.id, 'Cetak struk lewat Bluetooth', 'Printer thermal 58mm')
    expect(created).toMatchObject({ slug: 'cetak-struk-lewat-bluetooth', status: 'review', vote_count: 1, voted: true, editable: true, source: 'portal' })
    expect(created.author).toEqual({ kind: 'visitor', name: 'Tamu', deleted: false })

    const similar = await (await visitor('kasir-belugro', null, '/posts/similar?q=struk%20bluetooth')).json<SimilarPost[]>()
    expect(similar.map(item => item.id)).toEqual([created.id])
    expect(await (await visitor('kasir-belugro', null, '/posts/similar?q=ab')).json()).toEqual([])

    expect(await (await vote('kasir-belugro', b, created.id)).json()).toEqual({ voted: true, vote_count: 2 })
    expect(await (await vote('kasir-belugro', b, created.id)).json()).toEqual({ voted: false, vote_count: 1 })

    const staff = await call('/api/feedback/posts', { method: 'POST', cookie, body: { productId: product.id, boardId: board.id, title: 'Cetak struk ulang' } })
    expect(await staff.json<PostDetail>()).toMatchObject({ slug: 'cetak-struk-ulang', vote_count: 0, source: 'staff', author: { kind: 'staff', name: 'owner' } })
    const again = await post('kasir-belugro', a, board.id, 'Cetak struk lewat Bluetooth')
    expect(again.slug).toBe('cetak-struk-lewat-bluetooth-2')

    const page = await (await visitor('kasir-belugro', a, '/posts?sort=newest&q=bluetooth')).json<PostPage>()
    expect(page.posts.map(item => [item.id, item.voted])).toEqual([[again.id, true], [created.id, true]])
  })

  it('lets the author edit within 15 minutes until someone else reacts; others get 404', async () => {
    const { board } = await setup()
    const a = token(), b = token()
    const created = await post('kasir-belugro', a, board.id, 'Ekspor laporan ke Excel')
    const edit = (who: string) => visitor('kasir-belugro', who, `/posts/${created.id}`, { method: 'PUT', body: { title: 'Ekspor laporan ke XLSX', body: 'Per bulan' } })
    expect((await edit(b)).status).toBe(404)
    const edited = await (await edit(a)).json<PostDetail>()
    expect(edited).toMatchObject({ title: 'Ekspor laporan ke XLSX', slug: 'ekspor-laporan-ke-excel', body: 'Per bulan' })

    await vote('kasir-belugro', b, created.id)
    expect((await edit(a)).status).toBe(403)
    expect((await detail('kasir-belugro', a, created.id)).editable).toBe(false)
    await vote('kasir-belugro', b, created.id)
    await sql(db => db.exec('UPDATE fb_posts SET created_at = created_at - ? WHERE id = ?', 16 * 60 * 1000, created.id))
    expect((await edit(a)).status).toBe(403)
    expect((await visitor('kasir-belugro', a, `/posts/${created.id}`, { method: 'DELETE' })).status).toBe(403)
  })
})

describe('merge', () => {
  it('counts a visitor who voted on both posts once, and unmerge gives back exactly the duplicate votes', async () => {
    const { cookie, product, board } = await setup()
    const [a, b, c] = [token(), token(), token()]
    const root = await post('kasir-belugro', a, board.id, 'Mode gelap untuk aplikasi')
    const duplicate = await post('kasir-belugro', b, board.id, 'Tema gelap dong')
    await vote('kasir-belugro', a, duplicate.id)
    await vote('kasir-belugro', c, duplicate.id)

    const merge = (id: number, targetId: number) => call(`/api/feedback/posts/${id}/merge`, { method: 'POST', cookie, body: { productId: product.id, targetId } })
    const merged = await (await merge(duplicate.id, root.id)).json<PostDetail>()
    expect(merged).toMatchObject({ id: root.id, vote_count: 3, merged: [{ id: duplicate.id, title: 'Tema gelap dong' }] })
    expect((await merge(root.id, duplicate.id)).status).toBe(400)

    // Voting on the merged post votes on the root; a visitor who voted on both toggles off all their votes.
    expect(await (await vote('kasir-belugro', b, duplicate.id)).json()).toEqual({ voted: false, vote_count: 2 })
    expect(await (await vote('kasir-belugro', b, duplicate.id)).json()).toEqual({ voted: true, vote_count: 3 })
    const list = await (await visitor('kasir-belugro', c, '/posts')).json<PostPage>()
    expect(list.posts.map(item => [item.id, item.voted])).toEqual([[root.id, true]])

    const back = await (await call(`/api/feedback/posts/${duplicate.id}/merge?productId=${product.id}`, { method: 'DELETE', cookie })).json<PostDetail>()
    expect(back).toMatchObject({ id: duplicate.id, merged_into: null, vote_count: 2 })
    expect((await detail('kasir-belugro', null, root.id)).vote_count).toBe(2)
  })

  it('keeps merged_into on a root: merging into a merged post uses its root, merging a root re-points its posts', async () => {
    const { cookie, product, board } = await setup()
    const [w, x, y, z] = [token(), token(), token(), token()]
    const one = await post('kasir-belugro', w, board.id, 'Diskon per item')
    const two = await post('kasir-belugro', x, board.id, 'Diskon tiap barang')
    const three = await post('kasir-belugro', y, board.id, 'Potongan harga per produk')
    const four = await post('kasir-belugro', z, board.id, 'Promo per barang')
    const merge = (id: number, targetId: number) => call(`/api/feedback/posts/${id}/merge`, { method: 'POST', cookie, body: { productId: product.id, targetId } })
    await merge(two.id, one.id)
    expect((await (await merge(three.id, two.id)).json<PostDetail>()).id).toBe(one.id)
    // A root cannot go into one of its own merged posts.
    expect((await merge(one.id, three.id)).status).toBe(400)
    const root = await (await merge(one.id, four.id)).json<PostDetail>()
    expect(root).toMatchObject({ id: four.id, vote_count: 4 })
    const merged = await sql(db => db.exec<{ id: number; merged_into: number | null; vote_count: number }>('SELECT id, merged_into, vote_count FROM fb_posts ORDER BY id').toArray())
    expect(merged).toEqual([
      { id: one.id, merged_into: four.id, vote_count: 1 }, { id: two.id, merged_into: four.id, vote_count: 1 },
      { id: three.id, merged_into: four.id, vote_count: 1 }, { id: four.id, merged_into: null, vote_count: 4 },
    ])
  })
})

describe('staff moderation', () => {
  it('changes status and board one by one or in bulk, and deleting a root brings back its merged posts', async () => {
    const { cookie, product, board, boards } = await setup()
    const [a, b] = [token(), token()]
    const one = await post('kasir-belugro', a, board.id, 'Sinkron offline')
    const two = await post('kasir-belugro', b, board.id, 'Mode offline penuh')
    const update = (id: number, body: object) => call(`/api/feedback/posts/${id}`, { method: 'PUT', cookie, body: { productId: product.id, ...body } })
    const planned = await (await update(one.id, { status: 'planned', pinned: true })).json<PostDetail>()
    expect(planned).toMatchObject({ status: 'planned', pinned: true })
    expect(planned.status_changed_at).toBeGreaterThanOrEqual(one.status_changed_at)
    expect((await update(one.id, { status: 'selesai' })).status).toBe(400)
    expect((await update(one.id, { boardId: 999 })).status).toBe(404)

    const bulk = await call('/api/feedback/posts/bulk', { method: 'PUT', cookie, body: { productId: product.id, ids: [one.id, two.id, 999], status: 'progress', boardId: boards[2]!.id } })
    expect(await bulk.json()).toEqual({ updated: 2 })
    const roadmap = await (await visitor('kasir-belugro', null, '/posts?status=progress')).json<PostPage>()
    // The pinned post comes first for the public.
    expect(roadmap.posts.map(item => [item.id, item.board_id])).toEqual([[one.id, boards[2]!.id], [two.id, boards[2]!.id]])

    await call(`/api/feedback/posts/${two.id}/merge`, { method: 'POST', cookie, body: { productId: product.id, targetId: one.id } })
    expect((await call(`/api/feedback/posts/${one.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await detail('kasir-belugro', null, two.id)).toMatchObject({ merged_into: null, vote_count: 1 })
  })
})

describe('comments', () => {
  it('nests one level, hides internal notes from the public, and counts only visible comments', async () => {
    const { cookie, product, board } = await setup()
    const a = token(), b = token()
    const created = await post('kasir-belugro', a, board.id, 'Struk bisa pakai logo toko')
    const comment = async (who: string, body: unknown) => (await visitor('kasir-belugro', who, `/posts/${created.id}/comments`, { method: 'POST', body })).json<Comment>()
    const first = await comment(b, { body: 'Setuju, penting' })
    const reply = await comment(a, { body: 'Terima kasih', parentId: first.id })
    const nested = await comment(b, { body: 'Sama-sama', parentId: reply.id })
    expect([reply.parent_id, nested.parent_id]).toEqual([first.id, first.id])
    expect((await visitor('kasir-belugro', b, `/posts/${created.id}/comments`, { method: 'POST', body: { body: 'Rahasia', internal: true } })).status).toBe(404)

    const note = await call(`/api/feedback/posts/${created.id}/comments`, { method: 'POST', cookie, body: { productId: product.id, body: 'Cek printer struk', internal: true } })
    expect(await note.json<Comment>()).toMatchObject({ internal: true, author: { kind: 'staff', name: 'owner' } })
    const team = await (await call(`/api/feedback/posts/${created.id}/comments`, { method: 'POST', cookie, body: { productId: product.id, body: 'Sedang kami cek' } })).json<Comment>()

    const seen = await detail('kasir-belugro', b, created.id)
    expect(seen.comment_count).toBe(4)
    expect(seen.comments.map(item => item.body)).toEqual(['Setuju, penting', 'Terima kasih', 'Sama-sama', 'Sedang kami cek'])
    expect(seen.comments.map(item => item.mine)).toEqual([false, false, true, false])
    expect((await call(`/api/feedback/posts/${created.id}?productId=${product.id}`, { cookie }).then(r => r.json<PostDetail>())).comments).toHaveLength(5)

    // Someone replied to `first`: its author can no longer edit it; staff delete it, and it stays as a deleted placeholder.
    expect((await visitor('kasir-belugro', b, `/comments/${first.id}`, { method: 'PUT', body: { body: 'Ubah' } })).status).toBe(403)
    expect((await visitor('kasir-belugro', a, `/comments/${nested.id}`, { method: 'DELETE' })).status).toBe(404)
    expect((await call(`/api/feedback/comments/${first.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await visitor('kasir-belugro', b, `/comments/${nested.id}`, { method: 'DELETE' })).status).toBe(200)
    const after = await detail('kasir-belugro', null, created.id)
    expect(after.comments.map(item => [item.deleted, item.body])).toEqual([[true, ''], [false, 'Terima kasih'], [false, 'Sedang kami cek']])
    expect(after.comment_count).toBe(2)
    expect((await call(`/api/feedback/comments/${team.id}`, { method: 'PUT', cookie, body: { productId: product.id, body: 'Sudah dicek' } })).status).toBe(200)
  })
})

describe('access', () => {
  it('answers 404 for a private board, an archived product, and a post or token of another product', async () => {
    const { cookie, product, board, boards } = await setup()
    const other = await (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Tumpiru', slug: 'tumpiru' } })).json<Product>()
    const a = token()
    const created = await post('kasir-belugro', a, board.id, 'Laporan stok harian')
    expect((await detail('tumpiru', a, created.id) as unknown as { error: string }).error).toBe('Masukan tidak ditemukan.')
    expect((await vote('tumpiru', a, created.id)).status).toBe(404)
    // The same token string in another product is a new guest there.
    const elsewhere = await post('tumpiru', a, (await (await call(`/api/feedback/boards?productId=${other.id}`, { cookie })).json<Board[]>())[0]!.id, 'Meja bisa digabung')
    expect(elsewhere.vote_count).toBe(1)
    expect(await sql(db => db.exec<{ n: number }>('SELECT COUNT(*) AS n FROM fb_visitors').one().n)).toBe(2)

    const privateBoard = boards[1]!
    await call(`/api/admin/feedback/boards/${privateBoard.id}`, { method: 'PUT', cookie, body: { productId: product.id, name: privateBoard.name, isPublic: false, acceptsPosts: true } })
    expect((await visitor('kasir-belugro', a, '/posts', { method: 'POST', body: { boardId: privateBoard.id, title: 'Tidak boleh' } })).status).toBe(404)
    const hidden = await (await call('/api/feedback/posts', { method: 'POST', cookie, body: { productId: product.id, boardId: privateBoard.id, title: 'Catatan internal tim' } })).json<PostDetail>()
    expect((await visitor('kasir-belugro', null, `/posts/${hidden.id}`)).status).toBe(404)
    expect(await (await visitor('kasir-belugro', null, '/posts/similar?q=internal')).json()).toEqual([])

    await call(`/api/admin/feedback/products/${product.id}/archive`, { method: 'PUT', cookie, body: { archived: true } })
    expect((await visitor('kasir-belugro', null, '/posts')).status).toBe(404)
    expect((await visitor('kasir-belugro', a, `/posts/${created.id}/vote`, { method: 'POST' })).status).toBe(404)
  })

  it('refuses guests when the product turns them off, and malformed tokens; staff routes need a session', async () => {
    const { cookie, product, board } = await setup()
    await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body: { settings: { allowGuests: false } } })
    const refused = await visitor('kasir-belugro', token(), '/posts', { method: 'POST', body: { boardId: board.id, title: 'Tamu tidak boleh' } })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ code: 'guests-off' })
    expect(await sql(db => db.exec<{ n: number }>('SELECT COUNT(*) AS n FROM fb_visitors').one().n)).toBe(0)
    expect((await visitor('kasir-belugro', 'pendek', '/posts')).status).toBe(400)
    expect((await visitor('kasir-belugro', null, '/posts', { method: 'POST', body: { boardId: board.id, title: 'Tanpa token' } })).status).toBe(400)
    expect((await call(`/api/feedback/posts?productId=${product.id}`)).status).toBe(401)
  })

  it('limits posts per visitor, and per IP at five times that', async () => {
    const { board } = await setup()
    const a = token()
    for (let i = 0; i < 10; i++) expect((await visitor('kasir-belugro', a, '/posts', { method: 'POST', body: { boardId: board.id, title: `Masukan nomor ${i}` }, ip: '10.0.0.1' })).status).toBe(201)
    const blocked = await visitor('kasir-belugro', a, '/posts', { method: 'POST', body: { boardId: board.id, title: 'Satu lagi' }, ip: '10.0.0.2' })
    expect(blocked.status).toBe(429)
    expect((await visitor('kasir-belugro', token(), '/posts', { method: 'POST', body: { boardId: board.id, title: 'Orang lain' }, ip: '10.0.0.1' })).status).toBe(201)
  })
})
