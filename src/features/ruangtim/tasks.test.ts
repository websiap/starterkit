import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Board, CardDetail, Comment, FileInfo, MovePreview, MyWork, ArchivedCard } from './contract-tasks'
import { call } from '../../../tests/helpers'
import { pendingEdits } from './app/pending'
import { projectDetail, projectBoard, projectWork, type Edit } from './app/task-edits'
import { api, company, room, upload, type Company } from './test-kit'

// Phase 1: lists, labels, cards, moves and copies, secret cards, checklists, comments, cheers, files, Tugas Saya.

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
const doc = (text: string, ...mentions: { id: number; label: string }[]) => ({
  type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }, ...mentions.map(m => ({ type: 'mention', attrs: { id: String(m.id), label: m.label } }))] }],
})

/** A project room (Mira is the Manager; Koko and Budi are in it) and its board. */
async function setup() {
  const people = await company()
  const roomId = await room(people.manager, 'Renovasi', [people.contributor, people.member])
  const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
  const [todo, doing, done, cancelled] = board.lists
  return { people, roomId, todo: todo!.id, doing: doing!.id, done: done!.id, cancelled: cancelled!.id }
}

const card = async (who: Company[keyof Company], listId: number, name: string, extra: Record<string, unknown> = {}) => {
  const created = await api<{ id: number }>(who, '/api/ruangtim/cards', 'POST', { listId, name, ...extra })
  expect(created.status).toBe(201)
  return created.body.id
}
const detail = async (who: Company[keyof Company], id: number) => (await api<CardDetail>(who, `/api/ruangtim/cards/${id}`)).body

describe('pending edits', () => {
  it('rebases two rapid ticks over a concurrent edit without counting twice or rolling back the new intent', async () => {
    const { people, todo, roomId } = await setup()
    const me = people.manager
    const id = await card(me, todo, 'Serah terima', { memberIds: [me.id] })
    const list = (await api<{ id: number }>(me, `/api/ruangtim/cards/${id}/checklists`, 'POST', { name: 'Dokumen' })).body.id
    const item = (await api<{ id: number }>(me, `/api/ruangtim/checklists/${list}/items`, 'POST', { name: 'BAST' })).body.id
    const board = (await api<Board>(me, `/api/ruangtim/rooms/${roomId}/board`)).body
    const original = await detail(me, id)
    const tick: Edit = { kind: 'item', card: original, id: item, fields: { completed: true } }
    const queue = pendingEdits<Edit>()
    const first = Promise.withResolvers<boolean>()
    const second = Promise.withResolvers<boolean>()
    const committed: boolean[] = []
    const failed = queue.run('tick', tick, () => first.promise, ok => committed.push(ok))
    const view = projectDetail(original, tick)
    expect(projectDetail(view, tick).checklist.completed).toBe(1)
    expect(projectBoard(board, tick, view).cards[0]!.checklist.completed).toBe(1)
    expect(projectWork({ cards: [], items: [] }, tick, me.id, board, view).cards[0]!.checklist.completed).toBe(1)
    expect(original.checklist.completed).toBe(0)
    const retry = queue.run('tick', { ...tick, fields: { completed: false } }, () => second.promise, ok => committed.push(ok))
    const concurrent = { ...view, name: 'Baru' }
    first.reject(new Error('Ditolak'))
    await expect(failed).rejects.toThrow('Ditolak')
    expect(queue.snapshot().reduce(projectDetail, concurrent)).toMatchObject({ name: 'Baru', checklist: { completed: 0 } })
    second.resolve(true)
    await retry
    expect(committed).toEqual([true])
    expect(queue.snapshot()).toEqual([])
    const late = queue.run('tick', tick, async () => false, ok => committed.push(ok))
    queue.clear()
    await late
    expect(committed).toEqual([true])
  })
})

describe('lists', () => {
  it('lets room leaders create, rename, retype, reorder, archive, and restore lists; cards follow the type', async () => {
    const { people, roomId, todo, doing } = await setup()
    expect((await api(people.member, `/api/ruangtim/rooms/${roomId}/lists`, 'POST', { name: 'Review' })).status).toBe(403)
    const review = (await api<{ id: number }>(people.contributor, `/api/ruangtim/rooms/${roomId}/lists`, 'POST', { name: 'Review' })).body.id
    const id = await card(people.member, review, 'Cek RAB')
    expect((await api(people.contributor, `/api/ruangtim/lists/${review}`, 'PATCH', { completeType: 'done', index: 0 })).status).toBe(200)
    expect((await detail(people.member, id)).completeType).toBe('done')
    let board = (await api<Board>(people.member, `/api/ruangtim/rooms/${roomId}/board`)).body
    expect(board.lists[0]).toMatchObject({ id: review, completeType: 'done' })
    expect((await api(people.member, `/api/ruangtim/lists/${todo}`, 'PATCH', { name: 'X' })).status).toBe(403)
    expect((await api(people.contributor, `/api/ruangtim/lists/${doing}`, 'PATCH', { archived: true })).status).toBe(200)
    board = (await api<Board>(people.member, `/api/ruangtim/rooms/${roomId}/board`)).body
    expect(board.lists.map(list => list.id)).not.toContain(doing)
    const archived = await api<{ id: number }[]>(people.member, `/api/ruangtim/rooms/${roomId}/archive?type=lists&q=dikerja`)
    expect(archived.body.map(list => list.id)).toEqual([doing])
    await api(people.contributor, `/api/ruangtim/lists/${doing}`, 'PATCH', { archived: false })
    board = (await api<Board>(people.member, `/api/ruangtim/rooms/${roomId}/board`)).body
    expect(board.lists.at(-1)!.id).toBe(doing)
  })

  it('archives all cards of a list, which can be restored one by one', async () => {
    const { people, roomId, todo } = await setup()
    const a = await card(people.member, todo, 'Satu')
    await card(people.member, todo, 'Dua')
    const archived = await api<{ cardIds: number[] }>(people.manager, `/api/ruangtim/lists/${todo}/archive-cards`, 'POST')
    expect(archived.body.cardIds).toHaveLength(2)
    expect((await api<Board>(people.member, `/api/ruangtim/rooms/${roomId}/board`)).body.cards).toHaveLength(0)
    expect((await api<ArchivedCard[]>(people.member, `/api/ruangtim/rooms/${roomId}/archive?type=cards&q=sat`)).body.map(c => c.id)).toEqual([a])
    expect((await api(people.member, `/api/ruangtim/cards/${a}`, 'PATCH', { archived: false })).status).toBe(200)
    expect((await api<Board>(people.member, `/api/ruangtim/rooms/${roomId}/board`)).body.cards.map(c => c.id)).toEqual([a])
  })
})

describe('cards', () => {
  it('lets members create and edit their own cards; leaders edit any; members move only cards they are on', async () => {
    const { people, todo, doing } = await setup()
    const mine = await card(people.member, todo, 'Denah', { memberIds: [people.member.id, people.owner.id], dueAt: Date.now() + 86_400_000 })
    const theirs = await card(people.manager, todo, 'RAB')
    // Rina (owner) is not in the room but sees every room, so she can be a card member.
    expect((await detail(people.member, mine)).members.sort()).toEqual([people.owner.id, people.member.id].sort())
    expect((await api(people.member, `/api/ruangtim/cards/${mine}`, 'PATCH', { name: 'Denah lantai 2' })).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/cards/${theirs}`, 'PATCH', { name: 'X' })).status).toBe(403)
    expect((await api(people.contributor, `/api/ruangtim/cards/${theirs}`, 'PATCH', { name: 'RAB renovasi' })).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/cards/${theirs}/move`, 'POST', { listId: doing })).status).toBe(403)
    const moved = await api<{ fromListId: number; fromIndex: number }>(people.member, `/api/ruangtim/cards/${mine}/move`, 'POST', { listId: doing, index: 0 })
    expect(moved.body).toMatchObject({ fromListId: todo, fromIndex: 0 })
    const after = await detail(people.member, mine)
    expect(after).toMatchObject({ listId: doing, listName: 'Dikerjakan', name: 'Denah lantai 2', allowed: { edit: true, move: true, comment: true } })
    expect(await inMain(sql => sql.exec('SELECT from_list_id, to_list_id FROM rt_card_moves WHERE card_id = ? ORDER BY id', mine).toArray()))
      .toEqual([{ from_list_id: null, to_list_id: todo }, { from_list_id: todo, to_list_id: doing }])
    expect(await inMain(sql => sql.exec("SELECT action FROM rt_activity WHERE target_type = 'card' AND target_id = ? ORDER BY id", mine).toArray().map(row => row.action)))
      .toEqual(['card.create', 'card.rename', 'card.move'])
  })

  it('only undoes the acknowledged version, never a later move, archive or room transfer', async () => {
    const { people, roomId, todo, doing, done } = await setup()
    const id = await card(people.manager, todo, 'Tinjau')
    const path = `/api/ruangtim/cards/${id}`
    const move = (listId: number, ifUpdatedAt?: number) => api<{ updatedAt: number }>(people.manager, `${path}/move`, 'POST', { listId, ifUpdatedAt, roomId })
    const first = await move(doing)
    expect((await move(todo, first.body.updatedAt)).status).toBe(200)
    await move(done)
    expect((await move(todo, first.body.updatedAt)).status).toBe(409)
    expect((await detail(people.manager, id)).listId).toBe(done)
    expect((await move(todo, 0)).status).toBe(400)
    expect((await api(people.manager, `${path}/move`, 'POST', { listId: todo, roomId: roomId + 1 })).status).toBe(409)
    const archived = await api<{ updatedAt: number }>(people.manager, path, 'PATCH', { archived: true })
    await api(people.manager, path, 'PATCH', { archived: false, ifUpdatedAt: archived.body.updatedAt })
    await api(people.manager, path, 'PATCH', { archived: true })
    expect((await api(people.manager, path, 'PATCH', { archived: false, ifUpdatedAt: archived.body.updatedAt })).status).toBe(409)
    expect((await detail(people.manager, id)).archived).toBe(true)
  })
  it('copies the list type onto a card that enters it, for reports', async () => {
    const { people, todo, done, cancelled } = await setup()
    const id = await card(people.member, todo, 'Brief', { memberIds: [people.member.id] })
    await api(people.member, `/api/ruangtim/cards/${id}/move`, 'POST', { listId: done })
    const finished = await inMain(sql => sql.exec<{ complete_type: string; complete_set_at: number | null }>('SELECT complete_type, complete_set_at FROM rt_cards WHERE id = ?', id).one())
    expect(finished.complete_type).toBe('done')
    expect(finished.complete_set_at).toBeGreaterThan(0)
    await api(people.member, `/api/ruangtim/cards/${id}/move`, 'POST', { listId: cancelled })
    expect((await detail(people.member, id)).completeType).toBe('blocked')
    await api(people.member, `/api/ruangtim/cards/${id}/move`, 'POST', { listId: todo })
    expect(await inMain(sql => sql.exec('SELECT complete_type, complete_set_at FROM rt_cards WHERE id = ?', id).one())).toEqual({ complete_type: 'todo', complete_set_at: null })
  })

  it('orders cards by position, including moves to the top', async () => {
    const { people, roomId, todo } = await setup()
    const a = await card(people.manager, todo, 'A')
    const b = await card(people.manager, todo, 'B')
    const c = await card(people.manager, todo, 'C', { index: 0 })
    await api(people.manager, `/api/ruangtim/cards/${a}/move`, 'POST', { listId: todo, index: 2 })
    const order = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body.cards.map(card => card.id)
    expect(order).toEqual([c, b, a])
  })

  it('hides secret cards from everyone but their members and Pengelolaan; making one secret needs being on it', async () => {
    const { people, roomId, todo } = await setup()
    const id = await card(people.contributor, todo, 'Gaji', { memberIds: [people.contributor.id] })
    expect((await api(people.manager, `/api/ruangtim/cards/${id}`, 'PATCH', { secret: true })).status).toBe(409)
    expect((await api(people.contributor, `/api/ruangtim/cards/${id}`, 'PATCH', { secret: true })).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/cards/${id}`)).status).toBe(404)
    expect((await api(people.manager, `/api/ruangtim/cards/${id}`)).status).toBe(404)
    expect((await api<Board>(people.member, `/api/ruangtim/rooms/${roomId}/board`)).body.cards).toHaveLength(0)
    expect((await api(people.member, `/api/ruangtim/cards/${id}/comments`, 'POST', { content: doc('halo') })).status).toBe(404)
    expect((await api(people.admin, `/api/ruangtim/cards/${id}`)).status).toBe(200)
    // Leaving the members of a secret card would lock its last editor out.
    expect((await api(people.contributor, `/api/ruangtim/cards/${id}`, 'PATCH', { memberIds: [] })).status).toBe(409)
    expect((await detail(people.contributor, id)).members).toEqual([people.contributor.id])
  })

  it('moves a card to another room, keeping labels by name and members who belong there', async () => {
    const { people, roomId, todo } = await setup()
    const other = await room(people.manager, 'Pengadaan', [people.member])
    const otherBoard = (await api<Board>(people.manager, `/api/ruangtim/rooms/${other}/board`)).body
    const keep = (await api<{ id: number }>(people.member, `/api/ruangtim/rooms/${roomId}/labels`, 'POST', { name: 'Urgent', color: 'red' })).body.id
    const drop = (await api<{ id: number }>(people.member, `/api/ruangtim/rooms/${roomId}/labels`, 'POST', { name: 'Desain', color: 'blue' })).body.id
    await api(people.manager, `/api/ruangtim/rooms/${other}/labels`, 'POST', { name: 'urgent', color: 'red' })
    const id = await card(people.member, todo, 'Pesan keramik', { memberIds: [people.member.id, people.contributor.id], labelIds: [keep, drop] })
    await api(people.member, `/api/ruangtim/cards/${id}/comments`, 'POST', { content: doc('ukuran 60x60') })
    const target = otherBoard.lists[0]!.id

    const preview = await api<MovePreview>(people.member, `/api/ruangtim/cards/${id}/move?listId=${target}`)
    expect(preview.body).toEqual({ droppedLabels: ['Desain'], droppedMembers: ['Koko Kontributor'] })
    // Koko is not in the target room: he may not move it there.
    expect((await api(people.contributor, `/api/ruangtim/cards/${id}/move`, 'POST', { listId: target })).status).toBe(404)
    expect((await api(people.member, `/api/ruangtim/cards/${id}/move`, 'POST', { listId: target, index: 'top' })).status).toBe(200)
    const moved = await detail(people.member, id)
    expect(moved).toMatchObject({ roomId: other, listId: target, members: [people.member.id], comments: 1 })
    expect(moved.labels).toHaveLength(1)
    expect((await api(people.contributor, `/api/ruangtim/cards/${id}`)).status).toBe(404)
  })

  it('copies a card with the chosen parts', async () => {
    const { people, todo, doing } = await setup()
    const id = await card(people.member, todo, 'Survei lokasi', { memberIds: [people.member.id] })
    const checklist = (await api<{ id: number }>(people.member, `/api/ruangtim/cards/${id}/checklists`, 'POST', { name: 'Persiapan' })).body.id
    const item = (await api<{ id: number }>(people.member, `/api/ruangtim/checklists/${checklist}/items`, 'POST', { name: 'Meteran' })).body.id
    await api(people.member, `/api/ruangtim/checklist-items/${item}`, 'PATCH', { completed: true, memberIds: [people.member.id], dueAt: Date.now() + 3_600_000 })
    const copied = await api<{ id: number }>(people.member, `/api/ruangtim/cards/${id}/copy`, 'POST', { listId: doing, name: 'Survei lokasi 2', keep: ['checklists', 'itemMembers'], position: 'top' })
    expect(copied.status).toBe(201)
    const copy = await detail(people.member, copied.body.id)
    expect(copy).toMatchObject({ name: 'Survei lokasi 2', listId: doing, members: [], checklist: { total: 1, completed: 0 } })
    expect(copy.checklists[0]!.items[0]).toMatchObject({ name: 'Meteran', completed: false, members: [people.member.id], dueAt: null })
  })

  it('records "Dilihat oleh" once per person', async () => {
    const { people, todo } = await setup()
    const id = await card(people.manager, todo, 'Brief')
    await api(people.member, `/api/ruangtim/cards/${id}/seen`, 'POST')
    await api(people.member, `/api/ruangtim/cards/${id}/seen`, 'POST')
    expect((await detail(people.manager, id)).seenBy.map(seen => seen.id)).toEqual([people.member.id])
  })

  it('refuses bad input', async () => {
    const { people, todo } = await setup()
    expect((await api(people.member, '/api/ruangtim/cards', 'POST', { listId: todo, name: '' })).status).toBe(400)
    expect((await api(people.member, '/api/ruangtim/cards', 'POST', { listId: 99999, name: 'x' })).status).toBe(404)
    const id = await card(people.member, todo, 'x')
    expect((await api(people.member, `/api/ruangtim/cards/${id}`, 'PATCH', { description: '<script>' })).status).toBe(400)
    expect((await api(people.member, `/api/ruangtim/cards/${id}`, 'PATCH', { startAt: 2000, dueAt: 1000 })).status).toBe(400)
    expect((await api(people.member, `/api/ruangtim/cards/${id}`, 'PATCH', { cover: 12345 })).status).toBe(400)
  })
})

describe('checklists', () => {
  it('keeps the counts on the card and lets item members tick their items', async () => {
    const { people, todo } = await setup()
    const id = await card(people.manager, todo, 'Serah terima')
    const a = (await api<{ id: number }>(people.manager, `/api/ruangtim/cards/${id}/checklists`, 'POST', { name: 'Dokumen' })).body.id
    const b = (await api<{ id: number }>(people.manager, `/api/ruangtim/cards/${id}/checklists`, 'POST', { name: 'Lapangan' })).body.id
    const one = (await api<{ id: number }>(people.manager, `/api/ruangtim/checklists/${a}/items`, 'POST', { name: 'BAST' })).body.id
    const two = (await api<{ id: number }>(people.manager, `/api/ruangtim/checklists/${a}/items`, 'POST', { name: 'Foto' })).body.id
    await api(people.manager, `/api/ruangtim/checklist-items/${two}`, 'PATCH', { memberIds: [people.member.id] })
    expect((await api(people.member, `/api/ruangtim/checklist-items/${one}`, 'PATCH', { completed: true })).status).toBe(403)
    expect((await api(people.member, `/api/ruangtim/checklist-items/${two}`, 'PATCH', { completed: true })).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/checklist-items/${two}`, 'PATCH', { name: 'X' })).status).toBe(403)
    let card1 = await detail(people.member, id)
    expect(card1.checklist).toEqual({ total: 2, completed: 1 })
    expect(card1.checklists.map(list => [list.name, list.total, list.completed])).toEqual([['Dokumen', 2, 1], ['Lapangan', 0, 0]])
    // Move an item to the other checklist, copy a checklist, delete an item.
    await api(people.manager, `/api/ruangtim/checklist-items/${two}`, 'PATCH', { checklistId: b, index: 0 })
    await api(people.manager, `/api/ruangtim/checklists/${b}/copy`, 'POST')
    await api(people.manager, `/api/ruangtim/checklist-items/${one}`, 'DELETE')
    card1 = await detail(people.member, id)
    expect(card1.checklists.map(list => [list.name, list.total, list.completed])).toEqual([['Dokumen', 0, 0], ['Lapangan', 1, 1], ['Salinan Lapangan', 1, 0]])
    expect(card1.checklist).toEqual({ total: 2, completed: 1 })
    await api(people.manager, `/api/ruangtim/checklists/${a}`, 'DELETE')
    expect((await detail(people.member, id)).checklists).toHaveLength(2)
  })
})

describe('comments and cheers', () => {
  it('threads one level of replies, mentions people who can see the card, and deletes replies with their comment', async () => {
    const { people, todo } = await setup()
    const id = await card(people.manager, todo, 'Denah')
    const first = (await api<{ id: number }>(people.member, `/api/ruangtim/cards/${id}/comments`, 'POST', {
      content: doc('tolong cek ', { id: people.manager.id, label: 'Mira' }, { id: people.admin.id, label: 'Ade' }, { id: 99, label: 'x' }),
    })).body.id
    const reply = (await api<{ id: number }>(people.manager, `/api/ruangtim/cards/${id}/comments`, 'POST', { content: doc('siap'), parentId: first })).body.id
    // Answering a reply answers its comment.
    await api(people.contributor, `/api/ruangtim/cards/${id}/comments`, 'POST', { content: doc('saya juga'), parentId: reply })
    const comments = (await api<Comment[]>(people.member, `/api/ruangtim/cards/${id}/comments`)).body
    expect(comments).toHaveLength(1)
    expect(comments[0]!.replies.map(r => r.author?.fullName)).toEqual(['Mira Manager', 'Koko Kontributor'])
    expect(await inMain(sql => sql.exec("SELECT user_id FROM rt_mentions WHERE source_type = 'comment' AND source_id = ? ORDER BY user_id", first).toArray().map(row => row.user_id)))
      .toEqual([people.admin.id, people.manager.id].sort((a, b) => a - b))

    expect((await api(people.manager, `/api/ruangtim/comments/${first}`, 'PATCH', { content: doc('ubah') })).status).toBe(403)
    expect((await api(people.member, `/api/ruangtim/comments/${first}`, 'PATCH', { content: doc('tolong dicek ya') })).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/comments/${reply}`, 'DELETE')).status).toBe(403)
    await api(people.member, '/api/ruangtim/cheers', 'POST', { targetType: 'comment', targetId: reply, content: '👍' })
    expect((await api(people.manager, `/api/ruangtim/comments/${first}`, 'DELETE')).status).toBe(200)
    expect((await api<Comment[]>(people.member, `/api/ruangtim/cards/${id}/comments`)).body).toEqual([])
    expect(await inMain(sql => sql.exec("SELECT count(*) AS n FROM rt_cheers WHERE primary_type = 'comment'").one().n)).toBe(0)
  })

  it('toggles cheers on cards and comments', async () => {
    const { people, todo } = await setup()
    const id = await card(people.manager, todo, 'Brief')
    expect((await api(people.member, '/api/ruangtim/cheers', 'POST', { targetType: 'card', targetId: id, content: '👍' })).body).toEqual({ on: true })
    await api(people.contributor, '/api/ruangtim/cheers', 'POST', { targetType: 'card', targetId: id, content: '👍' })
    expect((await detail(people.member, id)).cheers).toEqual([{ content: '👍', count: 2, mine: true, names: ['Budi Anggota', 'Koko Kontributor'] }])
    expect((await api(people.member, '/api/ruangtim/cheers', 'POST', { targetType: 'card', targetId: id, content: '👍' })).body).toEqual({ on: false })
    expect((await detail(people.member, id)).cheers[0]).toMatchObject({ count: 1, mine: false })
    expect((await api(people.member, '/api/ruangtim/cheers', 'POST', { targetType: 'card', targetId: id, content: 'x'.repeat(17) })).status).toBe(400)
    const outsider = await room(people.manager, 'Lain')
    const hidden = await card(people.manager, (await api<Board>(people.manager, `/api/ruangtim/rooms/${outsider}/board`)).body.lists[0]!.id, 'Rahasia ruang')
    expect((await api(people.member, '/api/ruangtim/cheers', 'POST', { targetType: 'card', targetId: hidden, content: '👍' })).status).toBe(404)
  })
})

describe('files', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

  it('stores attachments in R2 and serves them only to people who see the card', async () => {
    const { people, todo } = await setup()
    const id = await card(people.member, todo, 'Foto lokasi', { memberIds: [people.member.id] })
    const sent = await upload(people.member, '/api/ruangtim/files', { name: '../foto depan.png', type: 'image/png', bytes: PNG }, { targetType: 'card', targetId: String(id) })
    expect(sent.status).toBe(201)
    const file = await sent.json<FileInfo>()
    expect(file).toMatchObject({ name: 'foto depan.png', kind: 'image', mimeType: 'image/png', size: PNG.length })
    const key = await inMain(sql => sql.exec<{ key: string }>('SELECT key FROM rt_files WHERE id = ?', file.id).one().key)
    expect(key).toMatch(new RegExp(`^rooms/\\d+/[0-9a-f]{24}/foto-depan\\.png$`))

    const served = await call(`/api/ruangtim/files/${file.id}`, { cookie: people.manager.cookie })
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG)
    const download = await call(`/api/ruangtim/files/${file.id}?unduh=1`, { cookie: people.manager.cookie })
    expect(download.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''foto%20depan.png")
    expect(download.headers.get('content-security-policy')).toContain('sandbox')
    await download.arrayBuffer()

    // Cover: an image of the card.
    expect((await api(people.member, `/api/ruangtim/cards/${id}`, 'PATCH', { cover: file.id })).status).toBe(200)
    expect((await detail(people.member, id)).cover).toBe(file.id)

    // A fake image is stored as binary; a member may not attach to someone else's card; a secret card hides its files.
    const fake = await upload(people.member, '/api/ruangtim/files', { name: 'x.png', type: 'image/png', bytes: new Uint8Array([1, 2, 3]) }, { targetType: 'card', targetId: String(id) })
    expect((await fake.json<FileInfo>()).mimeType).toBe('application/octet-stream')
    const managers = await card(people.manager, todo, 'Milik Mira')
    const refused = await upload(people.member, '/api/ruangtim/files', { name: 'a.txt', type: 'text/plain', bytes: PNG }, { targetType: 'card', targetId: String(managers) })
    expect(refused.status).toBe(403)
    await api(people.member, `/api/ruangtim/cards/${id}`, 'PATCH', { secret: true })
    expect((await api(people.manager, `/api/ruangtim/files/${file.id}`)).status).toBe(404)

    expect((await api(people.member, `/api/ruangtim/files/${file.id}`, 'PATCH', { name: 'depan.png' })).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/files/${file.id}`, 'DELETE')).status).toBe(200)
    expect((await detail(people.member, id)).cover).toBeNull()
    expect((await api(people.member, `/api/ruangtim/files/${file.id}`)).status).toBe(404)
  })

  it('refuses files above the Berkas setting and uploads that are not multipart', async () => {
    const { people, todo } = await setup()
    const id = await card(people.member, todo, 'Besar')
    await inMain(sql => sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('ruangtim.maxUploadMb', '1', '2026-01-01')"))
    const big = await upload(people.member, '/api/ruangtim/files', { name: 'besar.bin', type: 'application/octet-stream', bytes: new Uint8Array(1024 * 1024 + 1) }, { targetType: 'card', targetId: String(id) })
    expect(big.status).toBe(413)
    expect((await api(people.member, '/api/ruangtim/files', 'POST', { targetType: 'card', targetId: id })).status).toBe(415)
  })
})

describe('Tugas Saya', () => {
  it('lists my open cards and checklist items across rooms, without cards I can no longer see', async () => {
    const { people, todo, doing, done } = await setup()
    const a = await card(people.manager, todo, 'Denah', { memberIds: [people.member.id], dueAt: Date.now() - 3_600_000 })
    const started = await card(people.manager, doing, 'Survei', { memberIds: [people.contributor.id] })
    await card(people.manager, done, 'Selesai', { memberIds: [people.member.id] })
    await card(people.manager, todo, 'Bukan saya')
    const other = await card(people.manager, todo, 'RAB')
    const checklist = (await api<{ id: number }>(people.manager, `/api/ruangtim/cards/${other}/checklists`, 'POST', { name: 'Cek' })).body.id
    const item = (await api<{ id: number }>(people.manager, `/api/ruangtim/checklists/${checklist}/items`, 'POST', { name: 'Harga besi' })).body.id
    await api(people.manager, `/api/ruangtim/checklist-items/${item}`, 'PATCH', { memberIds: [people.member.id] })
    const work = (await api<MyWork>(people.member, '/api/ruangtim/tugas-saya')).body
    expect(work.cards.map(c => [c.id, c.roomName, c.listName, c.started])).toEqual([[a, 'Renovasi', 'Antrean', false]])
    // A card in an open list after the board's first one is in progress.
    expect((await api<MyWork>(people.contributor, '/api/ruangtim/tugas-saya')).body.cards.map(c => [c.id, c.started])).toEqual([[started, true]])
    expect(work.items.map(i => [i.name, i.cardName])).toEqual([['Harga besi', 'RAB']])
    const roomId = work.cards[0]!.roomId
    await api(people.member, `/api/ruangtim/rooms/${roomId}/members/${people.member.id}`, 'DELETE')
    expect((await api<MyWork>(people.member, '/api/ruangtim/tugas-saya')).body).toEqual({ cards: [], items: [] })
  })
})

describe('removed and deactivated accounts', () => {
  it('lose access to every task route', async () => {
    const { people, todo } = await setup()
    const id = await card(people.member, todo, 'Milik Budi')
    expect((await api(people.owner, `/api/admin/ruangtim/members/${people.member.id}`, 'PATCH', { active: false })).status).toBe(200)
    for (const [path, method] of [[`/api/ruangtim/cards/${id}`, 'GET'], ['/api/ruangtim/tugas-saya', 'GET'], ['/api/ruangtim/rooms', 'GET']] as const) {
      expect([401, 403]).toContain((await api(people.member, path, method)).status)
    }
    expect((await api(people.owner, `/api/admin/ruangtim/members/${people.contributor.id}`, 'DELETE')).status).toBe(200)
    expect([401, 403]).toContain((await api(people.contributor, `/api/ruangtim/cards/${id}`)).status)
    // What they wrote stays.
    expect((await detail(people.manager, id)).createdBy).toBe(people.member.id)
  })
})
