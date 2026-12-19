import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import { setVectorStoreDouble, type VectorStore } from './vectors'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { dumpChunks } from '@/features/backup/dump'

const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (db: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))
const synonyms: Record<string, string> = { printer: 'pencetak', hewan: 'kucing' }
const words = (text: string) => text.replace(/^task: search result \| query: /, '').replace(/^title: .*? \| text: /, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

function embedding(text: string): number[] {
  const vector = new Array<number>(256).fill(0)
  for (const word of words(text)) {
    const canonical = synonyms[word] ?? word
    let hash = 0
    for (const char of canonical) hash = (hash * 31 + char.charCodeAt(0)) % vector.length
    vector[hash]! += 1
  }
  const norm = Math.hypot(...vector) || 1
  return vector.map(value => value / norm)
}

function fakeStore() {
  const vectors = new Map<string, { values: number[]; user_id: number; space_id: number | null }>()
  const events: string[] = []
  const topKs: number[] = []
  let broken = false
  const store: VectorStore = {
    async embed(texts) {
      if (broken) throw new Error('Workers AI unavailable')
      return texts.map(embedding)
    },
    async upsert(items) {
      events.push('upsert')
      for (const item of items) vectors.set(item.id, { values: item.values, user_id: item.user_id, space_id: item.space_id })
    },
    async remove(ids) {
      events.push('remove')
      for (const id of ids) vectors.delete(id)
    },
    async query(values, userId, spaceId, topK) {
      if (broken) throw new Error('Vectorize unavailable')
      topKs.push(topK)
      return [...vectors].filter(([, item]) => item.user_id === userId && (spaceId === undefined || item.space_id === spaceId))
        .map(([id, item]) => ({ id, score: item.values.reduce((sum, value, index) => sum + value * values[index]!, 0) }))
        .filter(match => match.score > 0).sort((a, b) => b.score - a.score).slice(0, topK)
    },
  }
  setVectorStoreDouble(store)
  return { vectors, events, topKs, fail(value: boolean) { broken = value } }
}

afterEach(() => setVectorStoreDouble(null))

async function setup() {
  const { cookie, user } = await bootstrapAdmin()
  return { cookie, user }
}
async function createMemory(cookie: string, content: string) {
  const response = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content } })
  expect(response.status).toBe(201)
  return response.json<{ id: number; content: string }>()
}
async function setFloor(cookie: string, value: number) {
  const saved = await call('/api/admin/settings/memokit', { method: 'PUT', cookie, body: { changes: { 'memokit.semanticMinScore': value } } })
  expect(saved.status).toBe(200)
}
type Recalled = { mode: string; items: { id: number; entity_type: string; similarity?: number }[]; total: number }
async function recall(cookie: string, body: Record<string, unknown>) {
  const response = await call('/api/memokit/recall', { method: 'POST', cookie, body: { limit: 10, ...body } })
  expect(response.status).toBe(200)
  return response.json<Recalled>()
}
async function sync(cookie: string) {
  const response = await call('/api/memokit/sync', { method: 'POST', cookie, body: {} })
  expect(response.status).toBe(200)
  return response.json<{ upserted: number; deleted: number }>()
}

describe('Memokit semantic search and maintenance', () => {
  it('drops vector neighbours below the similarity floor instead of padding recall with noise', async () => {
    const { cookie } = await setup()
    fakeStore()
    const close = await createMemory(cookie, 'Kucing Oren.')
    const weak = await createMemory(cookie, 'Kucing tidur di sofa merah besar setiap sore hari ketika hujan turun deras sekali tanpa henti di rumah kami.')
    await sync(cookie)

    const response = await call('/api/memokit/recall', { method: 'POST', cookie, body: { query: 'hewan', limit: 10 } })
    expect(response.status).toBe(200)
    const result = await response.json<{ mode: string; items: { id: number }[] }>()
    expect(result.mode).toBe('hybrid')
    expect(result.items.map(item => item.id)).toEqual([close.id])
    expect(result.items.map(item => item.id)).not.toContain(weak.id)

    const unrelated = await call('/api/memokit/recall', { method: 'POST', cookie, body: { query: 'resep rendang padang', limit: 10 } })
    expect(await unrelated.json()).toMatchObject({ mode: 'hybrid', total: 0, items: [] })
  })

  it('TC-05 fuses FTS and vector rankings and falls back to FTS when bindings fail', async () => {
    const { cookie } = await setup()
    const store = fakeStore()
    const semantic = await createMemory(cookie, 'Pencetak termal baru.')
    const keyword = await createMemory(cookie, 'Printer gagal ditemukan setelah pembaruan aplikasi.')
    await sync(cookie)

    const response = await call('/api/memokit/recall', { method: 'POST', cookie, body: { query: 'printer', limit: 10 } })
    expect(response.status).toBe(200)
    const hybrid = await response.json<{ mode: string; items: { id: number }[] }>()
    expect(hybrid.mode).toBe('hybrid')
    expect(hybrid.items[0]?.id).toBe(keyword.id)
    expect(hybrid.items.map(item => item.id)).toContain(semantic.id)
    expect(hybrid.items.map(item => item.id)).toContain(keyword.id)

    store.fail(true)
    const fallback = await call('/api/memokit/recall', { method: 'POST', cookie, body: { query: 'printer', limit: 10 } })
    expect(await fallback.json()).toMatchObject({ mode: 'fts', items: [{ id: keyword.id }] })
  })

  it('TC-12 removes stale vectors before upserts and serializes simultaneous syncs', async () => {
    const { cookie, user } = await setup()
    const store = fakeStore()
    const old = await createMemory(cookie, 'Delete this indexed memory.')
    await sync(cookie)
    expect(store.vectors.has(`m:${old.id}`)).toBe(true)
    await call(`/api/memokit/memories/${old.id}`, { method: 'DELETE', cookie })
    const replacement = await createMemory(cookie, 'Index this replacement memory.')

    store.events.length = 0
    const results = await Promise.all([sync(cookie), sync(cookie)])
    expect(results.reduce((total, result) => total + result.deleted, 0)).toBe(1)
    expect(results.reduce((total, result) => total + result.upserted, 0)).toBeGreaterThan(0)
    expect(store.events.indexOf('remove')).toBeGreaterThanOrEqual(0)
    expect(store.events.indexOf('upsert')).toBeGreaterThan(store.events.indexOf('remove'))
    expect(store.vectors.has(`m:${old.id}`)).toBe(false)
    expect(store.vectors.has(`m:${replacement.id}`)).toBe(true)

    const dump = await sql(db => [...dumpChunks(db, { appName: 'Memokit', username: 'owner', now: new Date() })].join(''))
    expect(dump).toContain('INSERT INTO "mk_memories"')
    expect(dump).not.toMatch(/INSERT INTO "mk_(vectors|vector_deletes|api_keys|maintenance_runs)"/)
    const status = await call('/api/memokit/status', { cookie })
    expect(await status.json()).toMatchObject({ pending: 0, indexed: 1 })
    expect(await sql(db => db.exec<{ n: number }>('SELECT count(*) n FROM mk_vectors WHERE user_id=?', user.id).one().n)).toBe(1)
  })

  it('runs queued indexing and daily maintenance from the alarm without re-embedding unchanged content', async () => {
    const { cookie } = await bootstrapAdmin()
    const store = fakeStore()
    const memory = await createMemory(cookie, 'Delayed maintenance')
    const scheduled = await runInDurableObject(main(), async (instance, state) => {
      const alarm = await state.storage.getAlarm()
      await instance.alarm()
      return alarm
    })
    expect(scheduled).not.toBeNull()
    expect(store.vectors.has(`m:${memory.id}`)).toBe(true)
    expect(await sql(db => db.exec("SELECT status FROM mk_maintenance_runs WHERE kind='dream_cycle'").one().status)).toBe('ok')
    await call(`/api/memokit/memories/${memory.id}`, { cookie, method: 'PATCH', body: { pinned: true } })
    expect(await sync(cookie)).toMatchObject({ upserted: 0 })
  })

  it('paginates keyword fallback and reports unavailable bindings on manual sync', async () => {
    const { cookie } = await bootstrapAdmin()
    const one = await createMemory(cookie, 'Laporan April')
    const two = await createMemory(cookie, 'Laporan Mei')
    const ids = []
    for (const page of [1, 2]) {
      const response = await call(`/api/memokit/memories?q=Laporan&size=1&page=${page}`, { cookie })
      const result = await response.json<{ mode: string; items: { id: number }[] }>()
      expect(result.mode).toBe('fts')
      ids.push(result.items[0].id)
    }
    expect(ids.sort()).toEqual([one.id, two.id])
    expect((await call('/api/memokit/sync', { cookie, method: 'POST', body: {} })).status).toBe(503)
  })

  it('TC-13 refreshes decay, rebuilds wikilinks, and reports candidates without deleting them', async () => {
    const { cookie, user } = await setup()
    fakeStore()
    await call('/api/memokit/docs', { method: 'POST', cookie, body: { slug: 'dream-note', title: 'Dream note', content: 'Linked knowledge.' } })
    const memory = await createMemory(cookie, 'Old fact [[dream-note]] should remain for review later.')
    const duplicate = await createMemory(cookie, 'Old fact [[dream-note]] should remain for review later today.')
    await sql(db => {
      db.exec('DELETE FROM mk_doc_links WHERE memory_id=?', memory.id)
      db.exec("UPDATE mk_memories SET created_at=?, importance=0.05, decay_score=0.9 WHERE id=? AND user_id=?", new Date(Date.now() - 40 * 86_400_000).toISOString(), memory.id, user.id)
    })

    const response = await call('/api/memokit/dream', { method: 'POST', cookie, body: {} })
    expect(response.status).toBe(200)
    const cycle = await response.json<{ orphans: { id: number; decay_score: number }[]; near_duplicates: { first_id: number; second_id: number }[] }>()
    expect(cycle.orphans.some(item => item.id === memory.id && item.decay_score < 0.25)).toBe(true)
    expect(cycle.near_duplicates).toContainEqual(expect.objectContaining({ first_id: memory.id, second_id: duplicate.id }))
    expect(await sql(db => db.exec<{ n: number }>('SELECT count(*) n FROM mk_doc_links WHERE user_id=? AND memory_id=?', user.id, memory.id).one().n)).toBe(1)
    expect((await call(`/api/memokit/memories/${memory.id}`, { cookie })).status).toBe(200)
  })

  it('lets the admin move the similarity floor without a deploy', async () => {
    const { cookie } = await setup()
    fakeStore()
    const close = await createMemory(cookie, 'Kucing Oren.')
    const middling = await createMemory(cookie, 'Kucing tidur di sofa merah.')
    await sync(cookie)

    // cosine('hewan', 'Kucing Oren.') = 0.71 and cosine('hewan', 'Kucing tidur di sofa merah.') = 0.45; the default floor is 0.5.
    expect((await recall(cookie, { query: 'hewan' })).items.map(item => item.id)).toEqual([close.id])
    await setFloor(cookie, 0.4)
    expect((await recall(cookie, { query: 'hewan' })).items.map(item => item.id)).toEqual([close.id, middling.id])
    await setFloor(cookie, 0.8)
    expect(await recall(cookie, { query: 'hewan' })).toMatchObject({ total: 0, items: [] })
    // The floor is meant to be tuned by numbers: with it at 0, every hit that came from the vector index shows its cosine.
    await setFloor(cookie, 0)
    const scored = await recall(cookie, { query: 'hewan' })
    expect(scored.items.map(item => [item.id, item.similarity])).toEqual([[close.id, 0.707], [middling.id, 0.447]])
    const refused = await call('/api/admin/settings/memokit', { method: 'PUT', cookie, body: { changes: { 'memokit.semanticMinScore': 1.5 } } })
    expect(refused.status).toBe(422)
  })

  it('uses salience, pin and importance only to break near-ties, never to outrank clearly better matches', async () => {
    const { cookie } = await setup()
    fakeStore()
    await setFloor(cookie, 0)
    // Vector-only matches (no keyword overlap with 'hewan'), ranked by cosine: 1, 0.71, 0.58, 0.5, 0.45, 0.41.
    const best = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'Kucing', memory_type: 'preference' } })
    const ids = [(await best.json<{ id: number }>()).id]
    for (const content of ['Kucing a', 'Kucing a b', 'Kucing a b c', 'Kucing a b c d']) ids.push((await createMemory(cookie, content)).id)
    const boosted = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'Kucing a b c d e', memory_type: 'decision', pinned: true, importance: 1 } })
    const boostedId = (await boosted.json<{ id: number }>()).id
    await sync(cookie)

    const ranked = (await recall(cookie, { query: 'hewan' })).items.map(item => item.id)
    expect(ranked).toHaveLength(6)
    expect(ranked[0]).toBe(ids[0])
    // A pinned, important decision gains about 3.5%: from last place it reaches fourth at best.
    expect(ranked.indexOf(boostedId)).toBeGreaterThanOrEqual(3)
  })

  it('asks Vectorize for more neighbours when a type, tag or pin filter will run afterwards', async () => {
    const { cookie } = await setup()
    const store = fakeStore()
    await createMemory(cookie, 'Kucing Oren.')
    await sync(cookie)
    await recall(cookie, { query: 'hewan' })
    await recall(cookie, { query: 'hewan', memory_type: 'fact' })
    await recall(cookie, { query: 'hewan', tag: 'x' })
    await recall(cookie, { query: 'hewan', pinned: true })
    expect(store.topKs).toEqual([50, 100, 100, 100])
  })

  it('ignores filler words in keyword search unless the query is nothing else', async () => {
    const { cookie } = await setup()
    const noise = await createMemory(cookie, 'Kapan kita pergi ke pantai yang indah.')
    const real = await createMemory(cookie, 'Rapat mingguan tim hari Rabu.')
    expect((await recall(cookie, { query: 'kapan rapat mingguan tim diadakan yang' })).items.map(item => item.id)).toEqual([real.id])
    expect((await recall(cookie, { query: 'kapan yang' })).items.map(item => item.id)).toEqual([noise.id])
    const wants = await createMemory(cookie, 'Anak bungsu mau makan brokoli.')
    const nausea = await createMemory(cookie, 'Obat mual diminum sebelum makan.')
    expect((await recall(cookie, { query: 'mau mual' })).items.map(item => item.id)).toEqual([nausea.id])
    expect(wants.id).not.toBe(nausea.id)
  })

  it('lists vector hits by cosine, highest first, when asked, and keeps the hybrid order otherwise', async () => {
    const { cookie } = await setup()
    fakeStore()
    await setFloor(cookie, 0)
    const middling = await createMemory(cookie, 'Kucing tidur di sofa merah.')
    const close = await createMemory(cookie, 'Kucing Oren.')
    const keywordOnly = await createMemory(cookie, 'Rapat tidur siang tim.')
    await sync(cookie)

    const blended = await recall(cookie, { query: 'tidur hewan' })
    const bySimilarity = await recall(cookie, { query: 'tidur hewan', order: 'similarity' })
    // Hybrid rank puts the keyword hit above 'Kucing Oren.'; by cosine it comes last (0.632, 0.5, 0.354).
    expect(blended.items.map(item => item.id)).toEqual([middling.id, keywordOnly.id, close.id])
    expect(bySimilarity.items.map(item => item.id)).toEqual([middling.id, close.id, keywordOnly.id])
    expect((await call('/api/memokit/recall', { method: 'POST', cookie, body: { query: 'kucing', order: 'acak' } })).status).toBe(400)
  })

  it('merges memory and document keyword hits by position in each table, not by raw bm25', async () => {
    const { cookie } = await setup()
    const first = await createMemory(cookie, 'Zeta')
    await createMemory(cookie, 'Zeta zeta tambahan panjang untuk menurunkan skor bm25 memori kedua')
    await createMemory(cookie, 'Zeta lain dengan kalimat yang lebih panjang lagi supaya skornya turun jauh')
    const doc = await call('/api/memokit/docs', { method: 'POST', cookie, body: { slug: 'zeta-doc', title: 'Zeta', content: 'Zeta muncul satu kali di dokumen ini.' } })
    expect(doc.status).toBe(201)
    const hits = await recall(cookie, { query: 'zeta', limit: 4 })
    expect(hits.items.slice(0, 2).map(item => item.entity_type).sort()).toEqual(['chunk', 'memory'])
    expect(hits.items.some(item => item.id === first.id)).toBe(true)
  })
})
