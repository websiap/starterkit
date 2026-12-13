import { afterEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { chunkDocument, fuseRanked } from './kb/docs'
import { extractTextFromHtml, validateCrawlUrl } from './kb/crawl'
import { hybridSearchKb, syncVectors } from './kb/semantic'
import { setVectorStoreDouble, type VectorStore } from './kb/vectors'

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
    const setRes = await call('/api/admin/settings/sapabot-ai', {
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
})
