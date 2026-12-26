import { describe, expect, it } from 'vitest'
import type { Board, PostDetail, Product } from '@/features/feedback/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const TOKEN = 'portal-test-token'.padEnd(43, 'x')

async function setup() {
  const { cookie } = await bootstrapAdmin()
  const product = await (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Kasir Belugro', slug: 'kasir-belugro' } })).json<Product>()
  const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie })).json<Board[]>()
  const post = async (title: string, boardId = boards[0]!.id) => (await call('/api/feedback/v/kasir-belugro/posts', {
    method: 'POST', body: { boardId, title, body: 'Pakai **printer** thermal' }, headers: { 'X-Feedback-Visitor': TOKEN },
  })).json<PostDetail>()
  return { cookie, product, boards, post }
}

describe('portal pages', () => {
  it('renders the portal, a board, a post, and the roadmap with their own titles and canonical addresses', async () => {
    const { cookie, product, boards, post } = await setup()
    const created = await post('Cetak struk lewat Bluetooth')
    await call(`/api/feedback/posts/${created.id}`, { method: 'PUT', cookie, body: { productId: product.id, status: 'planned' } })

    const home = await (await call('/p/kasir-belugro')).text()
    expect(home).toContain('<title>Masukan &amp; Bantuan · Kasir Belugro</title>')
    expect(home).toContain('<link rel="canonical" href="http://example.com/p/kasir-belugro"/>')
    expect(home).toContain('Cetak struk lewat Bluetooth')
    expect(home).toContain('--primary:#0d7680')

    const board = await (await call(`/p/kasir-belugro/papan/${boards[0]!.slug}`)).text()
    expect(board).toContain(`<title>${boards[0]!.name} · Kasir Belugro</title>`)

    const page = await call(`/p/kasir-belugro/masukan/${created.slug}`)
    const html = await page.text()
    expect(html).toContain('<title>Cetak struk lewat Bluetooth · Kasir Belugro</title>')
    expect(html).toContain('<meta property="og:type" content="article"/>')
    expect(html).toContain('<strong>printer</strong>')

    expect(await (await call('/p/kasir-belugro/roadmap')).text()).toMatch(/Direncanakan[\s\S]*Cetak struk lewat Bluetooth/)
    expect((await call('/p/kasir-belugro/')).headers.get('Location')).toBe('/p/kasir-belugro')
    // With one product, the deploy's home is its portal.
    expect((await call('/')).headers.get('Location')).toBe('/p/kasir-belugro')
  })

  it('redirects a merged post to its root, and answers 404 for a private board, a missing post, and an archived product', async () => {
    const { cookie, product, boards, post } = await setup()
    const root = await post('Mode gelap')
    const duplicate = await post('Tema gelap')
    await call(`/api/feedback/posts/${duplicate.id}/merge`, { method: 'POST', cookie, body: { productId: product.id, targetId: root.id } })
    const moved = await call(`/p/kasir-belugro/masukan/${duplicate.slug}`)
    expect(moved.status).toBe(301)
    expect(moved.headers.get('Location')).toBe(`/p/kasir-belugro/masukan/${root.slug}`)

    const hidden = boards[1]!
    const hiddenPost = await post('Catatan rahasia', hidden.id)
    await call(`/api/admin/feedback/boards/${hidden.id}`, { method: 'PUT', cookie, body: { productId: product.id, name: hidden.name, isPublic: false, acceptsPosts: true } })
    expect((await call(`/p/kasir-belugro/masukan/${hiddenPost.slug}`)).status).toBe(404)
    expect((await call(`/p/kasir-belugro/papan/${hidden.slug}`)).status).toBe(404)
    expect((await call('/p/kasir-belugro/masukan/tidak-ada')).status).toBe(404)
    expect(await (await call('/sitemap.xml')).text()).not.toContain(hiddenPost.slug)

    await call(`/api/admin/feedback/products/${product.id}/archive`, { method: 'PUT', cookie, body: { archived: true } })
    expect((await call('/p/kasir-belugro')).status).toBe(404)
    expect((await call(`/p/kasir-belugro/masukan/${root.slug}`)).status).toBe(404)
  })

  it('lists every live portal and its posts in the sitemap, and points robots.txt to it', async () => {
    const { post } = await setup()
    const created = await post('Laporan stok harian')
    const sitemap = await (await call('/sitemap.xml')).text()
    expect(sitemap).toContain('<loc>http://example.com/p/kasir-belugro</loc>')
    expect(sitemap).toContain(`<loc>http://example.com/p/kasir-belugro/masukan/${created.slug}</loc>`)
    expect(await (await call('/robots.txt')).text()).toContain('Sitemap: http://example.com/sitemap.xml')
  })
})
