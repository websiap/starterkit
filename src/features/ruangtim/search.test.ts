// Search (phase 4): the FTS5 index kept by triggers, and hits filtered by the same access rules as opening the item.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Room } from './contract'
import type { SearchPage } from './contract-search'
import type { Board } from './contract-tasks'
import { ftsQuery } from './search'
import { api, company, room, type Session } from './test-kit'

const find = async (session: Session, q: string, extra = '') =>
  (await api<SearchPage>(session, `/api/ruangtim/search?q=${encodeURIComponent(q)}${extra}`)).body.hits

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

describe('ftsQuery', () => {
  it('quotes each word as a prefix and drops operators', () => {
    expect(ftsQuery('granit lokal')).toBe('"granit"* "lokal"*')
    expect(ftsQuery('a OR b NEAR(c) -d *')).toBe('"a"* "OR"* "b"* "NEAR"* "c"* "d"*')
    expect(ftsQuery('  ;;  ')).toBeNull()
  })
})

describe('search', () => {
  it('finds cards, comments, posts, docs, events, and room chat by words, prefixes, and without accents', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Renovasi Bu Sari', [people.member])
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    const card = (await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Pesan granit top table' })).body.id
    await api(people.member, `/api/ruangtim/cards/${card}/comments`, 'POST', { content: doc('Vendor granit minta DP 50 persen') })
    await api(people.manager, '/api/ruangtim/posts', 'POST', { roomId, title: 'Rapat di Café Senja', body: doc('Bahas desain bar') })
    await api(people.manager, '/api/ruangtim/docs', 'POST', { roomId, title: 'Notulen kickoff', body: doc('Granit lokal disetujui klien') })
    const start = Date.now() + 86_400_000
    await api(people.manager, '/api/ruangtim/events', 'POST', { roomId, title: 'Survei pemasangan granit', startsAt: start, endsAt: start + 3_600_000 })
    const info = (await api<Room>(people.manager, `/api/ruangtim/rooms/${roomId}`)).body
    await api(people.member, `/api/ruangtim/conversations/${info.conversationId}/messages`, 'POST', { text: 'Granitnya sudah sampai di lokasi' })

    const hits = await find(people.member, 'granit')
    expect(hits.map(hit => hit.kind).sort()).toEqual(['card', 'comment', 'doc', 'event', 'message'])
    // Titles rank above bodies.
    expect(hits[0]!.title).toMatch(/granit/i)
    expect(hits.find(hit => hit.kind === 'comment')).toMatchObject({ title: 'Pesan granit top table', where: 'Komentar', roomName: 'Renovasi Bu Sari' })
    expect(hits.find(hit => hit.kind === 'comment')!.snippet).toContain('\u0002granit\u0003')
    expect((await find(people.member, 'cafe')).map(hit => hit.title)).toEqual(['Rapat di Café Senja'])
    expect((await find(people.member, 'gran lok')).map(hit => hit.kind).sort()).toEqual(['doc', 'message']) // "Granitnya … lokasi" too
    expect((await find(people.member, 'granit', '&kind=card')).map(hit => hit.kind)).toEqual(['card'])
    expect((await find(people.member, 'renovasi')).map(hit => hit.kind)).toEqual(['room'])
  })

  it('never shows what the searcher may not open', async () => {
    const people = await company()
    const open = await room(people.manager, 'Proyek A', [people.member, people.contributor])
    const closed = await room(people.manager, 'Direksi', [people.contributor])
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${open}/board`)).body
    const secret = (await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Gaji rahasia kuartal', memberIds: [people.manager.id, people.contributor.id] })).body.id
    expect((await api(people.manager, `/api/ruangtim/cards/${secret}`, 'PATCH', { secret: true })).status).toBe(200)
    const closedBoard = (await api<Board>(people.manager, `/api/ruangtim/rooms/${closed}/board`)).body
    await api(people.manager, '/api/ruangtim/cards', 'POST', { listId: closedBoard.lists[0]!.id, name: 'Gaji direksi' })
    const direct = (await api<{ id: number }>(people.contributor, '/api/ruangtim/conversations', 'POST', { userId: people.manager.id })).body.id
    await api(people.contributor, `/api/ruangtim/conversations/${direct}/messages`, 'POST', { text: 'Soal gaji bulan depan' })

    expect(await find(people.member, 'gaji')).toEqual([])
    expect((await find(people.contributor, 'gaji')).map(hit => hit.kind).sort()).toEqual(['card', 'card', 'message'])
    // Administrators see every room and secret item, never other people's direct messages.
    expect((await find(people.admin, 'gaji')).map(hit => hit.kind).sort()).toEqual(['card', 'card'])
    // A room filter.
    expect((await find(people.contributor, 'gaji', `&room=${closed}`)).map(hit => hit.title)).toEqual(['Gaji direksi'])
  })

  it('follows renames and deletions in the same write', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Gudang', [people.member])
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    const card = (await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Stok semen' })).body.id
    await api(people.manager, `/api/ruangtim/cards/${card}`, 'PATCH', { name: 'Stok cat tembok' })
    expect(await find(people.member, 'semen')).toEqual([])
    expect((await find(people.member, 'tembok')).map(hit => hit.id)).toEqual([card])
    const comment = (await api<{ id: number }>(people.member, `/api/ruangtim/cards/${card}/comments`, 'POST', { content: doc('Tinggal tiga kaleng') })).body.id
    await api(people.member, `/api/ruangtim/cards/${card}/comments`, 'POST', { content: doc('Kaleng tambahan datang besok'), parentId: comment })
    expect(await find(people.member, 'kaleng')).toHaveLength(2)
    // Deleting a comment removes its replies too (cascade): both leave the index.
    expect((await api(people.member, `/api/ruangtim/comments/${comment}`, 'DELETE')).status).toBe(200)
    expect(await find(people.member, 'kaleng')).toEqual([])
  })

  it('indexes what existed before the migration (backfill) and keeps the index in a backup', async () => {
    const rows = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      state.storage.sql.exec("SELECT name FROM pragma_table_list WHERE type IN ('virtual', 'shadow') AND name LIKE 'rt_search%' ORDER BY name").toArray())
    expect(rows.map(row => row.name)).toEqual(['rt_search', 'rt_search_config', 'rt_search_content', 'rt_search_data', 'rt_search_docsize', 'rt_search_idx'])
    // HQ exists before any write: the migration put it in the index.
    const people = await company()
    expect((await find(people.member, 'HQ')).map(hit => hit.kind)).toContain('room')
  })
})
