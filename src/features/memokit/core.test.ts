import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Hits, Memory, Tombstone } from './contract'

const base = '/api/memokit'
const memories = `${base}/memories`
async function create(cookie: string, body: Record<string, unknown>) {
  const res = await call(memories, { method: 'POST', cookie, body })
  expect(res.status).toBe(201)
  return res.json<Memory & {redacted: boolean}>()
}
async function search(cookie: string, body: Record<string, unknown>, action = 'search') {
  const res = await call(`${base}/${action}`, { method: 'POST', cookie, body })
  expect(res.status).toBe(200)
  return res.json<Hits>()
}

describe('TC-01 · personal memories', () => {
  it('pins and edits one field without replacing others, and hides other owners on every path', async () => {
    const { cookie } = await bootstrapAdmin()
    const other = await accountSession(cookie)
    const m = await create(cookie, { content: 'Rapat pagi', importance: 0, tags: ['Tim', 'tim'], author_kind: 'agent', author: 'editor' })
    const path = `${memories}/${m.id}`
    expect(m).toMatchObject({ pinned: false, importance: 0, tags: ['tim'] })
    expect(m).not.toHaveProperty('normalized_hash')
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const res = await call(path, { cookie: other, method, body: method === 'PATCH' ? { pinned: true } : undefined })
      expect(res.status).toBe(404)
    }
    expect(await (await call(path, { cookie, method: 'PATCH', body: { pinned: true, content: 'Rapat malam' } })).json()).toMatchObject({ pinned: true, tags: ['tim'], importance: 0, author: 'editor' })
    expect((await search(cookie, { query: 'pagi' })).items).toEqual([])
    expect(await (await call(path, { cookie })).json()).toMatchObject({ content: 'Rapat malam', pinned: true })
    expect(await (await call(`${base}/stats`, { cookie: other })).json()).toMatchObject({ memories: 0 })
    const removed = await call(path, { cookie, method: 'DELETE' })
    expect(removed.status).toBe(200)
    expect(await removed.json()).toEqual({ deleted: true })
    expect((await call(path, { cookie })).status).toBe(404)
    expect((await search(cookie, { query: 'malam' })).items).toEqual([])
  })

  it('counts an explicit read as one access a day and never counts a search or recall', async () => {
    const { cookie } = await bootstrapAdmin()
    const other = await accountSession(cookie)
    const m = await create(cookie, { content: 'Catatan akses unik' })
    const path = `${memories}/${m.id}`
    expect(m).toMatchObject({ access_count: 0, last_accessed_at: null })
    await search(cookie, { query: 'akses' }, 'search')
    await search(cookie, { query: 'akses' }, 'recall')
    expect(await (await call(path, { cookie })).json()).toMatchObject({ access_count: 1 })
    expect(await (await call(path, { cookie })).json()).toMatchObject({ access_count: 1 })
    expect((await call(path, { cookie: other })).status).toBe(404)
    const db = env.DB.get(env.DB.idFromName('main'))
    await runInDurableObject(db, (_, state) => state.storage.sql.exec('UPDATE mk_memories SET last_accessed_at=? WHERE id=?', new Date(Date.now() - 2 * 86_400_000).toISOString(), m.id))
    expect(await (await call(path, { cookie })).json()).toMatchObject({ access_count: 2 })
    expect((await search(cookie, { query: 'akses' }, 'recall')).items[0]).toMatchObject({ id: m.id, access_count: 2 })
  })

  it('rejects forged fields and invalid ranges without storing partial data', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const patch of [{ user_id: 2 }, { memory_type: 'secret' }, { content: ' ' }, { content: 'a'.repeat(10001) }, { tags: Array(21).fill('x') }, { tags: ['b'.repeat(41)] }, { importance: 1.1 }, { entities: [''] }, { pinned: 1 }]) {
      expect((await call(memories, { method: 'POST', cookie, body: { content: 'Valid', ...patch } })).status).toBe(400)
    }
    expect(await (await call(memories, { cookie })).json()).toEqual({ items: [], total: 0 })
    expect((await create(cookie, { content: 'a'.repeat(10000), importance: 1 })).content).toHaveLength(10000)
  })
})

it('TC-02 · redacts before indexing, including metadata and multiline keys; strict mode refuses the whole edit', async () => {
  const { cookie } = await bootstrapAdmin()
  const value = 'notARealCredential001'
  const content = `catatan\nDATABASE_PASSWORD="${value}"\n-----BEGIN RSA PRIVATE KEY-----\n${value}\n-----END RSA PRIVATE KEY-----\nakhir`
  const saved = await create(cookie, { content, author: `Bearer ${value}`, source: `sk-ant-${value}`, tags: [`ghp_${value}`] })
  expect(saved).toMatchObject({ content: 'catatan\nDATABASE_PASSWORD=[RAHASIA_DISEMBUNYIKAN]\n[RAHASIA_DISEMBUNYIKAN]\nakhir', redacted: true })
  expect(JSON.stringify(saved).toLowerCase()).not.toContain(value.toLowerCase())
  expect((await search(cookie, { query: value })).total).toBe(0)
  expect((await call('/api/admin/settings/memokit', { method: 'PUT', cookie, body: {changes: {'memokit.privacyMode': 'strict'}} })).status).toBe(200)
  const path = `${memories}/${saved.id}`
  const refused = await call(path, { cookie, method: 'PATCH', body: { content: `API_TOKEN=${value}`, pinned: true } })
  expect(refused.status).toBe(400)
  expect(await refused.json()).toEqual({ error: 'Memori ditolak karena mengandung rahasia atau kunci API.' })
  expect(await (await call(path, { cookie })).json()).toMatchObject({ pinned: false, content: saved.content })
})

it('TC-03 · blocks normalized repeats until the owner clears the tombstone, not another user', async () => {
  const { cookie } = await bootstrapAdmin()
  const other = await accountSession(cookie)
  const wrong = await create(cookie, { content: 'Ｆakta   Keliru!' })
  const keep = await create(cookie, { content: 'Benar' })
  const forgotten = await call(`${memories}/${wrong.id}?reason=wrong`, { cookie, method: 'DELETE' })
  expect(forgotten.status).toBe(200)
  const { tombstone_id } = await forgotten.json<{ deleted: true; tombstone_id: number }>()
  const body = { content: 'fakta keliru.' }
  for (const method of ['POST', 'PATCH']) {
    const path = method === 'POST' ? memories : `${memories}/${keep.id}`
    expect((await call(path, { cookie, method, body })).status).toBe(409)
  }
  await create(other, body)
  const [t] = await (await call(`${base}/tombstones`, { cookie })).json<Tombstone[]>()
  expect(t.preview).toBe(wrong.content)
  expect(t.id).toBe(tombstone_id)
  const path = `${base}/tombstones/${t.id}`
  expect((await call(path, { cookie: other, method: 'DELETE' })).status).toBe(404)
  expect((await call(path, { cookie, method: 'DELETE' })).status).toBe(200)
  await create(cookie, body)
})

it('TC-04 · scopes literal Indonesian/English keyword, tag and entity searches across search and recall', async () => {
  const { cookie } = await bootstrapAdmin()
  const other = await accountSession(cookie)
  const space = await (await call(`${base}/spaces`, { cookie, method: 'POST', body: { slug: 'work', title: 'Kerja' } })).json<{id:number}>()
  const chosen = await create(cookie, { content: 'Keputusan deployment', space_id: space.id, tags: ['Produksi'], entities: ['Bandung'], memory_type: 'decision', pinned: true })
  await create(cookie, { content: 'Keputusan deployment alternatif' })
  await create(other, { content: 'Keputusan deployment privat' })
  for (const action of ['search', 'recall']) {
    for (const filter of [{ space_id: space.id }, { pinned: true }, { memory_type: 'decision' }, { tag: 'Produksi' }]) {
      const results = await search(cookie, { query: 'Keputusan', ...filter }, action)
      expect(results.items.map(item => item.id)).toEqual([chosen.id])
    }
    expect((await search(cookie, { query: 'deployment' }, action)).total).toBe(2)
    expect((await search(cookie, { query: 'Bandung' }, action)).items[0].id).toBe(chosen.id)
    expect((await search(cookie, { query: 'produksi' }, action)).items[0].id).toBe(chosen.id)
    expect((await search(cookie, { query: '"*:' }, action)).items).toEqual([])
    for (const invalid of [{ query: '' }, { query: 'a'.repeat(501) }, { limit: 51 }, { limit: 0 }, { at: '2026-02-31T00:00:00Z' }]) {
      expect((await call(`${base}/${action}`, { method: 'POST', cookie, body: { query: 'deployment', ...invalid } })).status).toBe(400)
    }
  }
})

it('TC-02 · hides a password in an Indonesian sentence on every way in, and says so', async () => {
  const { cookie } = await bootstrapAdmin()
  const text = 'Kata sandi wifi rumah adalah melati123'
  const hidden = 'Kata sandi wifi rumah adalah [RAHASIA_DISEMBUNYIKAN]'
  const send = async (path: string, method: string, body: unknown, headers = {}) => (await call(path, { cookie: 'Authorization' in headers ? '' : cookie, method, body, headers })).json<Record<string, unknown>>()

  const saved = await create(cookie, { content: text, source: text, author: text, entities: [text] })
  expect(saved).toMatchObject({ content: hidden, source: hidden, author: hidden, entities: [hidden], redacted: true })
  const plain = await create(cookie, { content: 'Kata sandi harus diganti tiap bulan' })
  expect(plain).toMatchObject({ content: 'Kata sandi harus diganti tiap bulan', redacted: false })
  expect(await send(`${memories}/${plain.id}`, 'PATCH', { content: text })).toMatchObject({ content: hidden, redacted: true })
  expect(await send(`${base}/spaces`, 'POST', { slug: 'rumah', title: 'Rumah', description: text })).toMatchObject({ description: hidden, redacted: true })
  expect(await send(`${base}/docs`, 'POST', { slug: 'wifi', title: text, content: `# Wifi\n${text}` })).toMatchObject({ title: hidden, content: `# Wifi\n${hidden}`, redacted: true })
  expect(await send(`${base}/docs/wifi`, 'PUT', { title: 'Wifi', content: text })).toMatchObject({ content: hidden, redacted: true })
  const key = await send(`${base}/api-keys`, 'POST', { name: text, scope: 'write' })
  expect(key).toMatchObject({ name: hidden, redacted: true })
  expect(await send('/api/v1/memokit/memories', 'POST', { content: `${text}.` }, { Authorization: `Bearer ${key.token}` })).toMatchObject({ content: `${hidden}.`, redacted: true })
  const jsonl = [
    { type: 'memory', data: { content: `Impor: ${text}` } }, { type: 'document', data: { slug: 'impor', title: 'Impor', content: text } },
    { type: 'space', data: { slug: 'impor', title: 'Impor', description: text } }, { type: 'tombstone', data: { normalized_hash: 'a'.repeat(64), preview: text } },
  ].map(row => JSON.stringify(row)).join('\n')
  expect(await send(`${base}/import`, 'POST', { jsonl })).toMatchObject({ imported: 4, redacted: true })
  expect(await (await call(`${base}/export`, { cookie })).text()).not.toContain('melati123')
})
