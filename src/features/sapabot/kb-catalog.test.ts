import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { chunkDocument, fuseRanked } from './kb/docs'
import { extractTextFromHtml, validateCrawlUrl } from './kb/crawl'
import { hybridSearchKb, syncIfEnabled, syncVectors } from './kb/semantic'
import { setVectorStoreDouble, type VectorStore } from './kb/vectors'
import { parseActiveCell, parsePriceCell } from './catalog'

afterEach(() => {
  setVectorStoreDouble(null)
})

describe('sapabot KB chunking, FTS5, and hybrid Vectorize', () => {
  it('chunks Markdown by headings and paragraphs', () => {
    const chunks = chunkDocument('Panduan', '# Pengiriman\n\nKami kirim via JNE dan J&T.\n\n## Retur\n\nGaransi 7 hari.')
    expect(chunks).toHaveLength(2)
    expect(chunks[0]?.heading).toBe('Pengiriman')
    expect(chunks[1]?.heading).toBe('Retur')
  })

  it('supports KB CRUD and FTS5 search via API and RPC', async () => {
    const { cookie } = await bootstrapAdmin()

    const createRes = await call('/api/sapabot/kb', {
      method: 'POST',
      cookie,
      body: {
        title: 'Kebijakan Pengiriman',
        content: '# Ongkir\n\nGratis ongkir untuk pesanan di atas Rp150.000 ke seluruh Pulau Jawa.',
      },
    })
    expect(createRes.status).toBe(201)
    const { doc } = (await createRes.json()) as { doc: { id: string; chunk_count: number } }
    expect(doc.chunk_count).toBe(1)

    const hits = await database(env).sapabotSearchKbFts('gratis ongkir jawa', 5)
    expect(hits).toHaveLength(1)
    expect(hits[0]?.docId).toBe(doc.id)

    const updateRes = await call(`/api/sapabot/kb/${doc.id}`, {
      method: 'PUT',
      cookie,
      body: {
        title: 'Kebijakan Pengiriman',
        content: '# Ongkir\n\nPengiriman instan tersedia lewat GoSend dan GrabExpress.',
      },
    })
    expect(updateRes.status).toBe(200)

    expect(await database(env).sapabotSearchKbFts('pulau jawa', 5)).toHaveLength(0)
    expect(await database(env).sapabotSearchKbFts('gosend', 5)).toHaveLength(1)

    const delRes = await call(`/api/sapabot/kb/${doc.id}`, { method: 'DELETE', cookie })
    expect(delRes.status).toBe(200)
    expect(await database(env).sapabotSearchKbFts('gosend', 5)).toHaveLength(0)
  })

  it('syncs vectors and fuses FTS5 + semantic rankings when semantic search is enabled', async () => {
    const { cookie } = await bootstrapAdmin()
    // Enable semantic search setting via admin settings API
    const setRes = await call('/api/admin/settings/sapabot', {
      method: 'PUT',
      cookie,
      body: { changes: { 'sapabot.semanticSearch': true } },
    })
    expect(setRes.status).toBe(200)

    const docA = await database(env).sapabotSaveKbDoc({
      title: 'Pembayaran',
      content: 'Kami menerima QRIS, transfer BCA, dan kartu kredit.',
    })
    const docB = await database(env).sapabotSaveKbDoc({
      title: 'Jam Buka',
      content: 'Toko buka Senin sampai Sabtu pukul 09.00 hingga 18.00 WIB.',
    })

    const stored = new Map<number, number[]>()
    const removed: number[] = []
    const fakeStore: VectorStore = {
      async embed(texts) {
        return texts.map((_, i) => [i + 1])
      },
      async upsert(vectors) {
        for (const v of vectors) stored.set(v.id, v.values)
      },
      async remove(ids) {
        for (const id of ids) {
          stored.delete(id)
          removed.push(id)
        }
      },
      async query() {
        // Return docB's chunk ID with high semantic score even for a paraphrase query
        const ids = [...stored.keys()]
        return [{ id: ids[1]!, score: 0.92 }]
      },
    }
    setVectorStoreDouble(fakeStore)

    const synced = await syncVectors(env)
    expect(synced.upserted).toBe(2)
    expect(synced.deleted).toBe(0)

    // Query with no shared FTS keyword ("operasional" vs "Jam Buka") → semantic search finds docB!
    const hybrid = await hybridSearchKb(env, 'waktu operasional toko', 5)
    expect(hybrid.some(h => h.docId === docB.id)).toBe(true)

    // Deleting docA queues vector delete and removes it on next sync
    await database(env).sapabotDeleteKbDoc(docA.id)
    const synced2 = await syncVectors(env)
    expect(synced2.deleted).toBe(1)
    expect(removed).toHaveLength(1)

    expect(fuseRanked([10, 20], [20, 30], 3)[0]).toBe(20)
  })
})

describe('keywords', () => {
  const find = async (query: string) => (await database(env).sapabotSearchKbFts(query, 5)).map(hit => hit.docTitle)
  beforeEach(async () => {
    for (const [title, content] of [
      ['Brownies kukus', 'Kode BRW-01. Harga Rp60.000.'], ['Brownies panggang', 'Kode BRW-02. Harga Rp75.000.'],
      ['Jam buka', 'Toko yang ramah ini buka pukul 08.00.'],
    ] as const) await database(env).sapabotSaveKbDoc({ title, content })
  })

  it('keep a code and a price whole', async () => {
    expect(await find('BRW-02')).toEqual(['Brownies panggang'])
    expect(await find('yang harganya 60.000 apa?')).toEqual(['Brownies kukus'])
  })

  it('are not the words of every question, unless there is nothing else', async () => {
    expect(await find('apakah ada yang jual ban mobil?')).toEqual([])
    expect(await find('kapan buka?')).toEqual(['Jam buka'])
    expect(await find('yang ini')).toEqual(['Jam buka'])
    expect(await find('"-/. AND (')).toEqual([])
  })
})

describe('the search by meaning', () => {
  const vectors = new Map<number, number[]>()
  let score = 0.8
  let broken: 'embed' | 'query' | 'slow' | null = null
  const store: VectorStore = {
    embed: async texts => { if (broken === 'embed') throw new Error('Workers AI gagal: 4006 daily free allocation used'); return texts.map(() => [1]) },
    upsert: async list => { for (const { id, values } of list) vectors.set(id, values) },
    remove: async ids => { for (const id of ids) vectors.delete(id) },
    query: async () => {
      if (broken === 'query') throw new Error('Vectorize gagal: index not found')
      if (broken === 'slow') await new Promise(() => {})
      return [...vectors.keys()].map(id => ({ id, score }))
    },
  }
  let cookie = ''
  const api = (method: string, path: string, body?: unknown) => call(`/api/sapabot/kb${path}`, { method, cookie, body })
  const status = () => database(env).sapabotSemanticStatus()
  const synced = () => vi.waitFor(async () => {
    const { totalChunks, indexedChunks, pendingDeletes } = await status()
    expect([indexedChunks, pendingDeletes, vectors.size]).toEqual([totalChunks, 0, totalChunks])
  })
  beforeEach(async () => {
    vectors.clear()
    score = 0.8
    broken = null
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    cookie = (await bootstrapAdmin()).cookie
    await call('/api/admin/settings/sapabot', { method: 'PUT', cookie, body: { changes: { 'sapabot.semanticSearch': true } } })
    setVectorStoreDouble(store)
  })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('follows every change of the documents by itself, and never gives back an old text', async () => {
    const { doc } = await (await api('POST', '', { title: 'Jam buka', content: 'Pukul 08.00.' })).json<{ doc: { id: string } }>()
    await synced()
    expect(vectors.size).toBe(1)
    const old = [...vectors.keys()][0]!
    await api('PUT', `/${doc.id}`, { title: 'Jam buka', content: 'Pukul 10.00.' })
    vectors.set(old, [1])
    expect((await hybridSearchKb(env, 'operasional')).map(hit => hit.content)).not.toContain('Pukul 08.00.')
    vectors.delete(old)
    await synced()
    expect((await hybridSearchKb(env, 'operasional')).map(hit => hit.content)).toEqual(['Pukul 10.00.'])
    await api('DELETE', `/${doc.id}`)
    await synced()
    expect(vectors.size).toBe(0)
  })

  it('sends what the Tim CS saves, and lets only the Pemilik send again', async () => {
    const staff = await accountSession(cookie)
    expect((await call('/api/sapabot/kb', { method: 'POST', cookie: staff, body: { title: 'Jam buka', content: 'Pukul 08.00.' } })).status).toBe(201)
    await synced()
    expect(vectors.size).toBe(1)
    const embed = vi.spyOn(store, 'embed')
    for (const body of [{}, { full: true }]) expect((await call('/api/sapabot/kb/reindex', { method: 'POST', cookie: staff, body })).status).toBe(403)
    expect(embed).not.toHaveBeenCalled()
    expect(await status()).toMatchObject({ totalChunks: 1, indexedChunks: 1 })
    expect(await (await api('POST', '/reindex', { full: true })).json()).toMatchObject({ ok: true, upserted: 1 })
  })

  it('costs nothing while it is off', async () => {
    await call('/api/admin/settings/sapabot', { method: 'PUT', cookie, body: { changes: { 'sapabot.semanticSearch': false } } })
    const embed = vi.spyOn(store, 'embed')
    await api('POST', '', { title: 'Jam buka', content: 'Pukul 08.00.' })
    await syncIfEnabled(env)
    await hybridSearchKb(env, 'operasional')
    expect(embed).not.toHaveBeenCalled()
  })

  it('leaves out what is only the nearest of nothing', async () => {
    await api('POST', '', { title: 'Jam buka', content: 'Pukul 08.00.' })
    await synced()
    expect(await hybridSearchKb(env, 'presiden Prancis')).toHaveLength(1)
    score = 0.55
    expect(await hybridSearchKb(env, 'presiden Prancis')).toEqual([])
  })

  it.each(['embed', 'query', 'slow'] as const)('goes on with keywords when the account does not answer: %s', async how => {
    await api('POST', '', { title: 'Jam buka', content: 'Pukul 08.00.' })
    await synced()
    broken = how
    if (how === 'slow') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const searching = hybridSearchKb(env, 'jam buka')
    if (how === 'slow') await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(5_000); expect(await Promise.race([searching, 'waiting'])).not.toBe('waiting') })
    expect((await searching).map(hit => hit.docTitle)).toEqual(['Jam buka'])
  })

  it('says in plain words that it cannot run, and catches up later', async () => {
    broken = 'embed'
    expect((await api('POST', '', { title: 'Jam buka', content: 'Pukul 08.00.' })).status).toBe(201)
    const failed = await api('POST', '/reindex', {})
    expect(failed.status).toBe(502)
    const { error } = await failed.json<{ error: string }>()
    expect(error).toContain('Bot tetap mencari dengan kata kunci.')
    expect(error).not.toMatch(/4006|allocation/)
    expect(await status()).toMatchObject({ totalChunks: 1, indexedChunks: 0 })
    broken = null
    await syncIfEnabled(env)
    await synced()
    // Everything again, when the index lost what it had.
    vectors.clear()
    expect(await (await api('POST', '/reindex', { full: true })).json()).toMatchObject({ ok: true, upserted: 1 })
    expect(vectors.size).toBe(1)
  })

  it('does not mark a chunk that was deleted while it was sent', async () => {
    await database(env).sapabotMarkVectorsSynced([12345])
    expect((await status()).indexedChunks).toBe(0)
  })
})

describe('sapabot web crawler & catalog CRUD', () => {
  it('blocks private/localhost URLs and extracts readable text from HTML', () => {
    expect(validateCrawlUrl('http://localhost:8787/secret')).toBeNull()
    expect(validateCrawlUrl('http://127.0.0.1/admin')).toBeNull()
    expect(validateCrawlUrl('http://192.168.1.10/')).toBeNull()
    expect(validateCrawlUrl('https://toko.example.com/faq')?.hostname).toBe('toko.example.com')

    const parsed = extractTextFromHtml(
      '<html><head><title>FAQ Toko</title><style>body{color:red}</style></head><body><nav>Menu</nav><h1>Cara Pesan</h1><p>Pilih produk &amp; bayar via QRIS.</p><script>alert(1)</script></body></html>',
      'fallback',
    )
    expect(parsed.title).toBe('FAQ Toko')
    expect(parsed.content).toContain('Cara Pesan')
    expect(parsed.content).toContain('Pilih produk & bayar via QRIS.')
    expect(parsed.content).not.toContain('alert(1)')
    expect(parsed.content).not.toContain('Menu')
  })

  it('supports Catalog CRUD and active-only search', async () => {
    const { cookie } = await bootstrapAdmin()

    const r1 = await call('/api/sapabot/catalog', {
      method: 'POST',
      cookie,
      body: { name: 'Kopi Arabika Gayo 250g', sku: 'KOP-01', price: 85000, description: 'Single origin Aceh', active: true },
    })
    expect(r1.status).toBe(201)
    const { item: item1 } = (await r1.json()) as { item: { id: string } }

    const r2 = await call('/api/sapabot/catalog', {
      method: 'POST',
      cookie,
      body: { name: 'Kopi Robusta Nonaktif', sku: 'KOP-02', price: 50000, description: 'Stok habis', active: false },
    })
    expect(r2.status).toBe(201)

    const found = await database(env).sapabotSearchCatalog('kopi', 5)
    expect(found).toHaveLength(1)
    expect(found[0]?.sku).toBe('KOP-01')

    const bySku = await database(env).sapabotSearchCatalog('kop-01', 5)
    expect(bySku).toHaveLength(1)

    const del = await call(`/api/sapabot/catalog/${item1.id}`, { method: 'DELETE', cookie })
    expect(del.status).toBe(200)
    expect(await database(env).sapabotSearchCatalog('kopi', 5)).toHaveLength(0)
  })

  it('parses formatted price & active cells and imports catalog rows in bulk with SKU upsert', async () => {
    expect(parsePriceCell('Rp 85.000')).toBe(85000)
    expect(parsePriceCell('120000')).toBe(120000)
    expect(parsePriceCell('Rp 15.000,00')).toBe(15000)
    expect(parsePriceCell('')).toBeNull()
    expect(parsePriceCell('abc')).toBeNull()

    expect(parseActiveCell('')).toBe(true)
    expect(parseActiveCell('Ya')).toBe(true)
    expect(parseActiveCell('Tidak')).toBe(false)
    expect(parseActiveCell('nonaktif')).toBe(false)

    const { cookie } = await bootstrapAdmin()

    // Seed one existing SKU to test case-insensitive upsert
    const seed = await call('/api/sapabot/catalog', {
      method: 'POST',
      cookie,
      body: { name: 'Kopi Gayo Lama', sku: 'KOP-01', price: 70000, description: 'Lama', active: true },
    })
    expect(seed.status).toBe(201)

    // Preview with invalid rows should report cell-level issues (0-based row indices)
    const badPreview = await call('/api/sapabot/catalog/import/preview', {
      method: 'POST',
      cookie,
      body: {
        records: [
          { sku: 'KOP-02', name: '', price: 'Rp 50.000' },
          { sku: 'KOP-03', name: 'Kopi Toraja', price: 'gratis' },
          { sku: 'kop-03', name: 'Kopi Duplikat', price: '60000' },
        ],
      },
    })
    expect(badPreview.status).toBe(200)
    const badData = (await badPreview.json()) as {
      issues: Array<{ row: number; field?: string; message: string }>
    }
    expect(badData.issues.some(i => i.row === 0 && i.field === 'name')).toBe(true)
    expect(badData.issues.some(i => i.row === 1 && i.field === 'price')).toBe(true)
    expect(badData.issues.some(i => i.row === 2 && i.field === 'sku')).toBe(true)

    // Commit valid batch: updates KOP-01 (case-insensitive) and creates KOP-02 + SKU-less item
    const commitRes = await call('/api/sapabot/catalog/import/commit', {
      method: 'POST',
      cookie,
      body: {
        records: [
          { sku: 'kop-01', name: 'Kopi Gayo Baru', price: 'Rp 85.000', description: 'Single origin', active: 'Ya' },
          { sku: 'KOP-02', name: 'Kopi Robusta', price: '65.000', description: 'Body tebal', active: 'Tidak' },
          { name: 'Jasa Grinder', price: '10000', description: 'Giling halus' },
        ],
      },
    })
    expect(commitRes.status).toBe(200)
    const commitData = (await commitRes.json()) as { ok: boolean; created: number; updated: number }
    expect(commitData).toEqual({ ok: true, created: 2, updated: 1 })

    const listRes = await call('/api/sapabot/catalog', { cookie })
    const { items } = (await listRes.json()) as {
      items: Array<{ sku: string | null; name: string; price: number; active: boolean }>
    }
    expect(items).toHaveLength(3)
    expect(items.find(i => i.sku?.toUpperCase() === 'KOP-01')).toMatchObject({
      name: 'Kopi Gayo Baru',
      price: 85000,
      active: true,
    })
    expect(items.find(i => i.sku === 'KOP-02')).toMatchObject({
      name: 'Kopi Robusta',
      price: 65000,
      active: false,
    })
  })
})
