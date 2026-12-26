import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import type { Collection, Product, SemanticStatus } from '@/features/feedback/contract'
import { runTool, runWrites, semanticSearch, type TurnState } from '@/features/feedback/agent/tools'
import { setVectorStoreDouble, type VectorStore } from '@/features/feedback/vectors'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// Semantic search: the `vector_sync` job against an in-memory Workers AI and Vectorize (workerd cannot reach the real
// ones), the switch, resolving hits with the keyword search's visibility, and `search_help` fusing both searches.
const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))

// The fake model: a bag of words over 256 buckets, with a few synonyms so that a query finds a text sharing no word.
const SYNONYMS: Record<string, string> = { printer: 'pencetak', cetak: 'pencetak', bayar: 'pembayaran' }
const words = (text: string) => text.toLowerCase().replace(/^(title|task): [^|]*\| (text|query): /, '').match(/[a-z0-9]+/g) ?? []
function embedding(text: string) {
  const values = new Array<number>(256).fill(0)
  for (const word of words(text)) {
    const canonical = SYNONYMS[word] ?? word
    let hash = 0
    for (const char of canonical) hash = (hash * 31 + char.charCodeAt(0)) % 256
    values[hash]! += 1
  }
  const norm = Math.hypot(...values) || 1
  return values.map(value => value / norm)
}

function fakeStore() {
  const vectors = new Map<number, { productId: number; values: number[] }>()
  const calls = { embedded: [] as string[], removed: [] as number[] }
  let failing: string | null = null
  const store: VectorStore = {
    async embed(texts, kind) {
      if (failing) throw new Error(failing)
      calls.embedded.push(...texts.map(text => `${kind}:${text}`))
      return texts.map(embedding)
    },
    async upsert(list) { for (const { id, productId, values } of list) vectors.set(id, { productId, values }) },
    async remove(ids) { calls.removed.push(...ids); for (const id of ids) vectors.delete(id) },
    async query(values, productId, topK) {
      return [...vectors].filter(([, vector]) => vector.productId === productId)
        .map(([id, vector]) => ({ id, score: vector.values.reduce((sum, value, index) => sum + value * values[index]!, 0) }))
        .filter(match => match.score > 0).sort((a, b) => b.score - a.score).slice(0, topK)
    },
  }
  setVectorStoreDouble(store)
  return { vectors, calls, fail: (message: string | null) => { failing = message } }
}

afterEach(() => setVectorStoreDouble(null))

async function setup() {
  const { cookie } = await bootstrapAdmin()
  const create = async (name: string, slug: string) => (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name, slug } })).json<Product>()
  const product = await create('Kasir Belugro', 'kasir-belugro')
  const other = await create('Tumpiru', 'tumpiru')
  const collection = async (productId: number) => (await (await call(`/api/feedback/help?productId=${productId}`, { cookie })).json<{ collections: Collection[] }>()).collections[0]!
  const article = async (productId: number, title: string, body: string, extra: Record<string, unknown> = {}) =>
    (await (await call('/api/feedback/help/articles', { method: 'POST', cookie, body: { productId, collectionId: (await collection(productId)).id, title, summary: '', body, status: 'published', aiAllowed: true, ...extra } })).json<{ id: number }>()).id
  return { cookie, product, other, article, collection }
}

const status = async (cookie: string) => (await (await call('/api/admin/feedback/ai?days=7', { cookie })).json<{ semantic: SemanticStatus }>()).semantic
const setSemantic = (cookie: string, enabled: unknown) => call('/api/admin/feedback/ai/semantic', { method: 'PUT', cookie, body: { enabled } })
const chunkIds = () => sql(db => db.exec<{ id: number }>('SELECT id FROM fb_chunks ORDER BY id').toArray().map(row => row.id))

/** Runs the alarm until the `vector_sync` job is gone (each step is made due first). */
async function sync() {
  for (let step = 0; step < 50; step++) {
    const left = await sql(db => db.exec<{ attempts: number }>("SELECT attempts FROM fb_jobs WHERE kind = 'vector_sync'").toArray()[0])
    if (!left) return
    await sql(db => db.exec("UPDATE fb_jobs SET run_at = 0 WHERE kind = 'vector_sync'"))
    await runDurableObjectAlarm(main())
    if (left.attempts > 0) return // a failing step: one retry is enough to see it
  }
  throw new Error('The sync did not end.')
}

describe('the semantic index', () => {
  it('stays off and empty until an admin turns it on, then embeds every chunk', async () => {
    const { cookie, product, other, article } = await setup()
    const store = fakeStore()
    await article(product.id, 'Menyambungkan pencetak struk', 'Pasang pencetak lewat Bluetooth di menu Perangkat.')
    await article(other.id, 'Meja dan pesanan', 'Atur meja di menu Ruangan.')
    await sync()
    expect(store.calls.embedded).toEqual([])
    expect(await status(cookie)).toMatchObject({ enabled: false, indexed: 0, deletes: 0 })

    expect(await (await setSemantic(cookie, true)).json()).toMatchObject({ enabled: true, indexed: 0 })
    await sync()
    const ids = await chunkIds()
    expect([...store.vectors.keys()].sort((a, b) => a - b)).toEqual(ids)
    expect(store.calls.embedded.every(text => text.startsWith('document:title: '))).toBe(true)
    expect(await status(cookie)).toMatchObject({ enabled: true, chunks: ids.length, indexed: ids.length, deletes: 0, error: null })
    const owners = await sql(db => db.exec<{ id: number; product_id: number }>('SELECT id, product_id FROM fb_chunks').toArray())
    for (const { id, product_id } of owners) expect(store.vectors.get(id)!.productId).toBe(product_id)
  })

  it('follows edits and deletions, and empties the index when turned off', async () => {
    const { cookie, product, article, collection } = await setup()
    const store = fakeStore()
    await setSemantic(cookie, true)
    const id = await article(product.id, 'Pembayaran', 'Tunai dan QRIS.')
    const gone = await article(product.id, 'Lama', 'Artikel yang akan dihapus.')
    await sync()
    const before = await chunkIds()

    const saved = await call(`/api/feedback/help/articles/${id}`, { method: 'PUT', cookie, body: { productId: product.id, collectionId: (await collection(product.id)).id, title: 'Pembayaran', summary: '', body: 'Tunai, QRIS, dan kartu debit.', status: 'published', aiAllowed: true } })
    expect(saved.status).toBe(200)
    expect((await call(`/api/feedback/help/articles/${gone}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await status(cookie)).deletes).toBeGreaterThan(0)
    await sync()
    const after = await chunkIds()
    expect([...store.vectors.keys()].sort((a, b) => a - b)).toEqual(after)
    expect(store.calls.removed.length).toBeGreaterThan(0)
    expect(before.filter(chunk => !after.includes(chunk)).every(chunk => store.calls.removed.includes(chunk))).toBe(true)

    await setSemantic(cookie, false)
    await sync()
    expect(store.vectors.size).toBe(0)
    expect(await status(cookie)).toMatchObject({ enabled: false, indexed: 0, deletes: 0 })
    await article(product.id, 'Baru', 'Tidak diindeks selama mati.')
    await sync()
    expect(store.vectors.size).toBe(0)
  })

  it('records a failure, keeps the work, and catches up later; rebuild embeds everything again', async () => {
    const { cookie, product, article } = await setup()
    const store = fakeStore()
    await article(product.id, 'Pembayaran', 'Tunai dan QRIS.')
    store.fail('Kuota Workers AI habis.')
    await setSemantic(cookie, true)
    await sync()
    expect(await status(cookie)).toMatchObject({ indexed: 0, error: 'Kuota Workers AI habis.' })

    store.fail(null)
    await sync()
    const ids = await chunkIds()
    expect(await status(cookie)).toMatchObject({ indexed: ids.length, error: null })

    store.calls.embedded.length = 0
    expect((await call('/api/admin/feedback/ai/semantic', { method: 'POST', cookie, body: {} })).status).toBe(200)
    expect((await status(cookie)).indexed).toBe(0)
    await sync()
    expect(store.calls.embedded).toHaveLength(ids.length)
  })

  it('reports a Worker without the bindings', async () => {
    const { cookie, product, article } = await setup()
    await article(product.id, 'Pembayaran', 'Tunai dan QRIS.')
    await setSemantic(cookie, true)
    await sync()
    // The test Worker binds AI and VECTORS, but workerd cannot reach them: the error is the binding's own.
    expect((await status(cookie)).error).toBeTruthy()
    expect((await status(cookie)).indexed).toBe(0)
  })

  it('is for admins only and checks the switch', async () => {
    const { cookie } = await setup()
    expect((await setSemantic(cookie, 'ya')).status).toBe(400)
    const member = await accountSession(cookie, 'alice')
    expect((await setSemantic(member, true)).status).toBe(403)
    expect((await call('/api/admin/feedback/ai/semantic', { method: 'POST', cookie: member, body: {} })).status).toBe(403)
  })
})

describe('semantic search for the agent', () => {
  const turnState = (): TurnState => ({ read: new Map(), readPages: new Map(), cited: [], citedPages: [], cards: [], handoff: null })

  it('resolves hits with the keyword search\'s visibility, per product', async () => {
    const { cookie, product, other, article } = await setup()
    const store = fakeStore()
    await setSemantic(cookie, true)
    const shown = await article(product.id, 'Menyambungkan pencetak struk', 'Pasang pencetak lewat Bluetooth.')
    await article(product.id, 'Catatan internal pencetak', 'Hanya untuk tim.', { aiAllowed: false })
    await article(product.id, 'Draf pencetak', 'Belum terbit.', { status: 'draft' })
    await article(other.id, 'Pencetak dapur', 'Milik produk lain.')
    await sync()
    expect(store.vectors.size).toBeGreaterThan(3)

    const db = database(env)
    const hits = await semanticSearch(env, db, product.id)(['printer'])
    expect(hits).toHaveLength(1)
    expect(hits![0]!.map(hit => hit.source === 'article' && hit.article_id)).toEqual([shown])
    expect(await db.feedbackChunkHits(product.id, [999_999])).toEqual([])
  })

  it('finds by meaning in search_help, fused with the keyword search, and falls back to keywords', async () => {
    const { cookie, product, article } = await setup()
    fakeStore()
    const printer = await article(product.id, 'Menyambungkan pencetak struk', 'Pasang pencetak lewat Bluetooth di menu Perangkat.')
    const keyword = await article(product.id, 'Printer tidak terdeteksi', 'Periksa kabel USB dan nyalakan ulang.')
    const db = database(env)
    const search = (semantic = semanticSearch(env, db, product.id)) =>
      runTool(db, product.id, runWrites(db, 0), 'search_help', JSON.stringify({ queries: ['printer'] }), turnState(), () => {}, semantic)
    const articleIds = (text: string) => (JSON.parse(text) as { results: { article_id?: number }[] }).results.map(result => result.article_id)

    // Off: keywords only, so the article that says "pencetak" is not found.
    expect(articleIds(await search())).toEqual([keyword])

    await setSemantic(cookie, true)
    await sync()
    const both = articleIds(await search())
    expect(both).toContain(printer)
    expect(both[0]).toBe(keyword) // in both lists, so it ranks first

    // A failing semantic search leaves the keyword results.
    setVectorStoreDouble({ embed: async () => { throw new Error('down') }, upsert: async () => {}, remove: async () => {}, query: async () => [] })
    expect(articleIds(await search())).toEqual([keyword])
  })
})
