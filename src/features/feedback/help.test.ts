import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import type { Article, ArticleSummary, Collection, HelpHit, Product } from '@/features/feedback/contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { chunkArticle, searchHelp } from './help'

const inObject = <R,>(name: string, run: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(name)), (_, state) => run(state.storage))

let tokens = 0
const token = () => `h${String(++tokens).padStart(4, '0')}`.padEnd(43, 'x')

async function setup() {
  const { cookie } = await bootstrapAdmin()
  const create = async (name: string, slug: string) => (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name, slug } })).json<Product>()
  const product = await create('Kasir Belugro', 'kasir-belugro')
  const other = await create('Tumpiru', 'tumpiru')
  const center = await (await call(`/api/feedback/help?productId=${product.id}`, { cookie })).json<{ collections: Collection[] }>()
  return { cookie, product, other, mulai: center.collections[0]! }
}

const article = (cookie: string, productId: number, body: Record<string, unknown>) =>
  call('/api/feedback/help/articles', { method: 'POST', cookie, body: { productId, status: 'published', aiAllowed: true, ...body } })

const visitor = (slug: string, visitorToken: string | null, path: string, options: { method?: string; body?: unknown } = {}) =>
  call(`/api/feedback/v/${slug}${path}`, { ...options, headers: visitorToken ? { 'X-Feedback-Visitor': visitorToken } : {} })

afterEach(async () => {
  await inObject('restore', storage => storage.deleteAll())
})

describe('chunkArticle', () => {
  it('splits at ## and ### outside code blocks and keeps pieces under the limit', () => {
    const body = ['Pengantar singkat.', '## Langkah', 'Buka Pengaturan.', '```', '## bukan judul', '```', '### Uji cetak', 'Tekan Uji cetak.'].join('\n')
    expect(chunkArticle('Printer', body)).toEqual([
      { heading: 'Printer', text: 'Pengantar singkat.' },
      { heading: 'Printer › Langkah', text: 'Buka Pengaturan.\n```\n## bukan judul\n```' },
      { heading: 'Printer › Uji cetak', text: 'Tekan Uji cetak.' },
    ])
    const long = chunkArticle('Panjang', Array.from({ length: 30 }, (_, i) => `Paragraf ${i} ${'kata '.repeat(20)}`).join('\n\n'), 400)
    expect(long.length).toBeGreaterThan(5)
    expect(long.every(chunk => chunk.text.length <= 400)).toBe(true)
    expect(chunkArticle('Kosong', '')).toEqual([{ heading: 'Kosong', text: 'Kosong' }])
  })
})

describe('help center', () => {
  it('starts every product with "Mulai" and keeps collections per product', async () => {
    const { cookie, product, other, mulai } = await setup()
    expect(mulai).toMatchObject({ slug: 'mulai', name: 'Mulai', is_public: true, article_count: 0 })
    const created = await (await call('/api/feedback/help/collections', { method: 'POST', cookie, body: { productId: product.id, name: 'Artikel' } })).json<Collection>()
    // `artikel` is the portal's own path segment.
    expect(created.slug).toBe('artikel-2')
    expect((await call(`/api/feedback/help/collections/${created.id}`, { method: 'PUT', cookie, body: { productId: other.id, name: 'x' } })).status).toBe(404)
    const order = await call('/api/feedback/help/collections', { method: 'PUT', cookie, body: { productId: product.id, ids: [created.id, mulai.id] } })
    expect((await order.json<Collection[]>()).map(item => item.id)).toEqual([created.id, mulai.id])

    await article(cookie, product.id, { collectionId: created.id, title: 'Isi koleksi' })
    expect((await call(`/api/feedback/help/collections/${created.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(409)
  })

  it('writes chunks with the article, and search follows status, AI permission, and collection visibility', async () => {
    const { cookie, product, other, mulai } = await setup()
    const printer = await (await article(cookie, product.id, { collectionId: mulai.id, title: 'Menghubungkan printer struk', body: '## Printer USB\nColokkan kabel.\n\n## Bluetooth\nSedang dikerjakan.' })).json<Article>()
    expect(printer).toMatchObject({ slug: 'menghubungkan-printer-struk', status: 'published', ai_allowed: true })
    expect(printer.published_at).not.toBeNull()
    const billing = await (await article(cookie, product.id, { collectionId: mulai.id, title: 'Mengubah paket langganan', body: 'Buka Akun, lalu Langganan.', aiAllowed: false })).json<Article>()
    const draft = await (await article(cookie, product.id, { collectionId: mulai.id, title: 'Menambah kasir kedua', body: 'Langganan tim.', status: 'draft' })).json<Article>()
    // Another product's article never shows here.
    const elsewhere = await (await call(`/api/feedback/help?productId=${other.id}`, { cookie })).json<{ collections: Collection[] }>()
    await article(cookie, other.id, { collectionId: elsewhere.collections[0]!.id, title: 'Langganan Tumpiru', body: 'Langganan restoran.' })
    expect((await article(cookie, other.id, { collectionId: mulai.id, title: 'Salah produk' })).status).toBe(404)

    const chunks = await inObject('main', storage => storage.sql.exec<{ heading: string }>("SELECT heading FROM fb_chunks WHERE source_id = ? ORDER BY position", printer.id).toArray())
    expect(chunks.map(chunk => chunk.heading)).toEqual(['Menghubungkan printer struk › Printer USB', 'Menghubungkan printer struk › Bluetooth'])

    const search = (scope: 'public' | 'ai' | 'staff', q: string) => inObject('main', storage => searchHelp(storage.sql, product.id, q, scope).map(hit => hit.article_id))
    expect(await search('public', 'langganan')).toEqual([billing.id])
    expect(await search('ai', 'langganan')).toEqual([])
    expect((await search('staff', 'langganan')).sort()).toEqual([billing.id, draft.id].sort())
    // Every word first, then any word.
    expect(await search('public', 'bluetooth printer')).toEqual([printer.id])
    expect(await search('public', 'bluetooth zzzz')).toEqual([printer.id])

    // Saving replaces the chunks; a private collection hides its articles from the portal but not from the AI.
    await call(`/api/feedback/help/articles/${printer.id}`, { method: 'PUT', cookie, body: { productId: product.id, collectionId: mulai.id, title: 'Printer struk', body: 'Hanya USB.', status: 'published', aiAllowed: true } })
    expect(await search('public', 'bluetooth')).toEqual([])
    await call(`/api/feedback/help/collections/${mulai.id}`, { method: 'PUT', cookie, body: { productId: product.id, name: 'Mulai', isPublic: false } })
    expect(await search('public', 'usb')).toEqual([])
    expect(await search('ai', 'usb')).toEqual([printer.id])

    const hits = await (await visitor('kasir-belugro', null, '/articles?q=usb')).json<{ hits: HelpHit[] }>()
    expect(hits.hits).toEqual([])
    expect((await visitor('kasir-belugro', null, `/articles/${printer.id}`)).status).toBe(404)
  })

  it('records one helpful answer per visitor, and a new answer moves the count', async () => {
    const { cookie, product, mulai } = await setup()
    const created = await (await article(cookie, product.id, { collectionId: mulai.id, title: 'Impor produk dari Excel', body: 'Unduh templat.' })).json<Article>()
    const [a, b] = [token(), token()]
    const answer = (who: string, helpful: unknown) => visitor('kasir-belugro', who, `/articles/${created.id}/helpful`, { method: 'POST', body: { helpful } })
    expect(await (await answer(a, true)).json()).toEqual({ helpful: true, helpful_yes: 1, helpful_no: 0 })
    expect(await (await answer(b, true)).json()).toEqual({ helpful: true, helpful_yes: 2, helpful_no: 0 })
    expect(await (await answer(a, false)).json()).toEqual({ helpful: false, helpful_yes: 1, helpful_no: 1 })
    expect((await answer(a, 'ya')).status).toBe(400)
    expect((await (await visitor('kasir-belugro', a, `/articles/${created.id}`)).json<Article>()).helpful).toBe(false)
    expect((await (await visitor('kasir-belugro', null, `/articles/${created.id}`)).json<Article>()).helpful).toBeNull()
    // The article of one product is not found through another.
    expect((await visitor('tumpiru', a, `/articles/${created.id}/helpful`, { method: 'POST', body: { helpful: true } })).status).toBe(404)

    await call(`/api/feedback/help/articles/${created.id}`, { method: 'PUT', cookie, body: { productId: product.id, collectionId: mulai.id, title: 'Impor', status: 'draft', aiAllowed: true } })
    expect((await answer(b, false)).status).toBe(404)
  })

  it('reorders the articles of a collection and lets members edit', async () => {
    const { cookie, product, mulai } = await setup()
    const member = await accountSession(cookie, 'alice')
    const one = await (await article(member, product.id, { collectionId: mulai.id, title: 'Satu' })).json<Article>()
    const two = await (await article(member, product.id, { collectionId: mulai.id, title: 'Dua' })).json<Article>()
    const order = await call('/api/feedback/help/articles', { method: 'PUT', cookie: member, body: { productId: product.id, collectionId: mulai.id, ids: [two.id, one.id] } })
    expect((await order.json<ArticleSummary[]>()).map(item => item.id)).toEqual([two.id, one.id])
    expect((await call('/api/feedback/help/articles', { method: 'PUT', cookie: member, body: { productId: product.id, collectionId: mulai.id, ids: [two.id] } })).status).toBe(400)
    expect((await call(`/api/feedback/help/articles/${one.id}?productId=${product.id}`, { method: 'DELETE', cookie: member })).status).toBe(200)
    expect(await inObject('main', storage => storage.sql.exec('SELECT 1 FROM fb_chunks WHERE source_id = ?', one.id).toArray().length)).toBe(0)
  })

  it('keeps chunks searchable through a backup and restore', async () => {
    const { cookie, product, mulai } = await setup()
    const created = await (await article(cookie, product.id, { collectionId: mulai.id, title: 'Mencatat retur barang', body: '## Retur\nBarang kembali ke stok.' })).json<Article>()
    const dump = (await inObject('main', storage => [...dumpChunks(storage.sql, { appName: 'Feedback', username: 'owner', now: new Date() })])).join('')
    const found = await inObject('restore', storage => {
      storage.deleteAll()
      const body = dump.split('\n').filter(line => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(line)).join('\n')
      storage.transactionSync(() => {
        storage.sql.exec('PRAGMA defer_foreign_keys = ON')
        storage.sql.exec(body)
      })
      return {
        hits: searchHelp(storage.sql, product.id, 'retur stok', 'public').map(hit => hit.article_id),
        fts: storage.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM fb_chunks_fts').one().n,
        chunks: storage.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM fb_chunks').one().n,
      }
    })
    expect(found).toEqual({ hits: [created.id], fts: 1, chunks: 1 })
  })
})
