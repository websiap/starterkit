import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Room } from './contract'
import type { Board, CardCopy, CardDetail } from './contract-tasks'
import type { MessagePage } from './contract-comm'
import { api, company, room, upload } from './test-kit'

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
async function setup() {
  const people = await company()
  const roomId = await room(people.manager, 'Proyek', [people.contributor, people.member])
  const boardPath = `/api/ruangtim/rooms/${roomId}/board`
  const board = (await api<Board>(people.manager, boardPath)).body
  const listId = board.lists[0]!.id
  const create = (path: string, body: Record<string, unknown>, who = people.manager) => api<{ id: number }>(who, path, 'POST', body)
  return { people, roomId, boardPath, listId, create }
}

describe('create form retries', () => {
  it('deduplicates each destination, leaves deliberate repeats intact and rejects invalid IDs', async () => {
    const { create, roomId, people } = await setup()
    const startsAt = Date.UTC(2028, 0, 4, 9)
    const bodies = {
      rooms: { kind: 'project', name: 'Baru' }, folders: { roomId, name: 'Catatan' }, docs: { roomId, title: 'Isi' },
      posts: { roomId, title: 'Info', close: { kind: 'never' } },
      events: { roomId, title: 'Rapat', startsAt, endsAt: startsAt + 3600000, repeat: { freq: 'none' } },
      checkins: { roomId, question: 'Bagaimana?', days: [1], time: '08:00' },
    }
    for (const [kind, body] of Object.entries(bodies)) {
      const path = `/api/ruangtim/${kind}`
      const input = { ...body, clientId: crypto.randomUUID() }
      const original = await create(path, input)
      expect(original.status, kind).toBe(201)
      expect(await create(path, input), kind).toEqual(original)
      expect((await create(path, { ...body, clientId: crypto.randomUUID() })).body.id, kind).not.toBe(original.body.id)
      expect((await create(path, { ...body, clientId: 'x' })).status, kind).toBe(400)
      if (kind === 'folders') {
        const list = `/api/ruangtim/rooms/${roomId}/docs`
        expect((await api(people.manager, list)).body.entries).toContainEqual(expect.objectContaining({ clientId: input.clientId }))
        expect((await api(people.member, list)).body.entries).not.toContainEqual(expect.objectContaining({ clientId: input.clientId }))
      }
    }
  })
})

describe('task create IDs', () => {
  it('replays each operation once, keeps identical distinct submissions, and exposes correlation only to its actor', async () => {
    const { people, roomId, boardPath, listId, create } = await setup()
    const clientId = crypto.randomUUID()
    const listPath = `/api/ruangtim/rooms/${roomId}/lists`
    const list = await create(listPath, { name: 'Review', clientId })
    expect(list.status).toBe(201)
    expect(await create(listPath, { name: 'Review', clientId })).toEqual(list)
    const input = { listId, name: 'Sama', clientId, memberIds: [people.member.id] }
    const card = await create('/api/ruangtim/cards', input)
    expect(card.status).toBe(201)
    expect(await create('/api/ruangtim/cards', input)).toEqual(card)
    const distinct = await create('/api/ruangtim/cards', { ...input, clientId: crypto.randomUUID() })
    expect(distinct.body.id).not.toBe(card.body.id)
    const anotherActor = await create('/api/ruangtim/cards', input, people.contributor)
    expect(anotherActor.body.id).not.toBe(card.body.id)
    const anotherDestination = await create('/api/ruangtim/cards', { ...input, listId: list.body.id })
    expect(anotherDestination.body.id).not.toBe(card.body.id)
    const checklistPath = `/api/ruangtim/cards/${card.body.id}/checklists`
    const checklist = await create(checklistPath, { name: 'Cek', clientId })
    expect(checklist.status).toBe(201)
    expect(await create(checklistPath, { name: 'Cek', clientId })).toEqual(checklist)
    const itemPath = `/api/ruangtim/checklists/${checklist.body.id}/items`
    const item = await create(itemPath, { name: 'Sama', clientId })
    expect(item.status).toBe(201)
    expect(await create(itemPath, { name: 'Sama', clientId })).toEqual(item)
    for (const path of [`/api/ruangtim/checklists/${checklist.body.id}/copy`, `/api/ruangtim/checklist-items/${item.body.id}/copy`]) {
      const copied = await create(path, { clientId })
      expect(copied.status).toBe(201)
      expect(await create(path, { clientId })).toEqual(copied)
    }
    const ownBoard = (await api<Board>(people.manager, boardPath)).body
    expect(ownBoard.cards.find(row => row.id === card.body.id)).toMatchObject({ clientId })
    expect(ownBoard.lists.find(row => row.id === list.body.id)).toMatchObject({ clientId })
    const otherBoard = (await api<Board>(people.member, boardPath)).body
    expect(otherBoard.cards.find(row => row.id === card.body.id)).not.toHaveProperty('clientId')
    expect(otherBoard.lists.find(row => row.id === list.body.id)).not.toHaveProperty('clientId')
    const own = (await api<CardDetail>(people.manager, `/api/ruangtim/cards/${card.body.id}`)).body
    expect(own.checklists).toHaveLength(2)
    expect(own.checklists[0]).toMatchObject({ clientId })
    expect(own.checklists[0]!.items).toHaveLength(2)
    expect(own.checklists[0]!.items.every(row => row.clientId === clientId)).toBe(true)
    const other = (await api<CardDetail>(people.member, `/api/ruangtim/cards/${card.body.id}`)).body
    expect(other.checklists.every(row => !('clientId' in row) && row.items.every(item => !('clientId' in item)))).toBe(true)
    expect(await inMain(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM rt_activity WHERE action = 'card.create' AND target_id = ?", card.body.id).one().n)).toBe(1)
    expect(await inMain(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM rt_notifications WHERE kind = 'assigned' AND target_id = ?", card.body.id).one().n)).toBe(1)
  })

  it('rechecks source, destination, current permission, and deleted results without leaking or recreating IDs', async () => {
    const { people, roomId, listId, create } = await setup()
    const input = { listId, name: 'Milik Budi', clientId: crypto.randomUUID() }
    const card = await create('/api/ruangtim/cards', input, people.member)
    const path = `/api/ruangtim/cards/${card.body.id}/checklists`
    const checklistInput = { name: 'Cek', clientId: crypto.randomUUID() }
    const checklist = await create(path, checklistInput, people.member)
    expect((await api(people.member, `/api/ruangtim/checklists/${checklist.body.id}`, 'DELETE')).status).toBe(200)
    expect((await create(path, checklistInput, people.member)).status).toBe(404)
    expect((await api(people.manager, `/api/ruangtim/rooms/${roomId}/members/${people.member.id}`, 'DELETE')).status).toBe(200)
    const refused = await create('/api/ruangtim/cards', input, people.member)
    expect(refused.status).toBe(404)
    expect(refused.body).not.toHaveProperty('id')
    expect((await create(path, checklistInput, people.member)).status).toBe(404)
    const listInput = { name: 'Review', clientId: crypto.randomUUID() }
    const listPath = `/api/ruangtim/rooms/${roomId}/lists`
    expect((await create(listPath, listInput, people.contributor)).status).toBe(201)
    await api(people.manager, `/api/ruangtim/rooms/${roomId}/members/${people.contributor.id}`, 'PATCH', { role: 'member' })
    expect((await create(listPath, listInput, people.contributor)).status).toBe(403)
    await api(people.manager, `/api/ruangtim/rooms/${roomId}`, 'PATCH', { archived: true })
    expect((await create('/api/ruangtim/cards', input)).status).toBe(409)
  })

  it('keeps identical list, checklist and item submissions distinct, with and without IDs, and replays before the item limit', async () => {
    const { people, roomId, listId, create } = await setup()
    const card = await create('/api/ruangtim/cards', { listId, name: 'Awal' })
    const paths = [
      `/api/ruangtim/rooms/${roomId}/lists`,
      `/api/ruangtim/cards/${card.body.id}/checklists`,
    ]
    const firstChecklist = await create(paths[1]!, { name: 'Sama' })
    paths.push(`/api/ruangtim/checklists/${firstChecklist.body.id}/items`)
    for (const path of paths) {
      const first = await create(path, { name: 'Sama', clientId: crypto.randomUUID() })
      const second = await create(path, { name: 'Sama', clientId: crypto.randomUUID() })
      const legacy = await create(path, { name: 'Sama' })
      const legacyAgain = await create(path, { name: 'Sama' })
      expect(first.status).toBe(201)
      expect(second.status).toBe(201)
      expect(new Set([first.body.id, second.body.id, legacy.body.id, legacyAgain.body.id]).size).toBe(4)
    }
    const path = paths[2]!
    const input = { name: 'Batas', clientId: crypto.randomUUID() }
    const item = await create(path, input)
    await inMain(sql => {
      const count = sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_checklist_items WHERE checklist_id = ?', firstChecklist.body.id).one().n
      for (let i = count; i < 100; i++) sql.exec('INSERT INTO rt_checklist_items (checklist_id, card_id, name, position, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', firstChecklist.body.id, card.body.id, `Item ${i}`, i * 1024, people.manager.id, Date.now(), Date.now())
    })
    expect(await create(path, input)).toEqual(item)
    expect((await create(path, { ...input, clientId: crypto.randomUUID() })).status).toBe(409)
    expect((await api(people.manager, `/api/ruangtim/checklist-items/${item.body.id}`, 'DELETE')).status).toBe(200)
    expect((await create(path, input)).status).toBe(404)
  })

  it('rechecks both source and destination access before acknowledging a card-copy replay', async () => {
    const { people, listId, create } = await setup()
    const targetRoom = await room(people.manager, 'Tujuan', [people.member])
    const targetList = (await api<Board>(people.manager, `/api/ruangtim/rooms/${targetRoom}/board`)).body.lists[0]!.id
    const source = await create('/api/ruangtim/cards', { listId, name: 'Sumber', memberIds: [people.manager.id] })
    const path = `/api/ruangtim/cards/${source.body.id}/copy`
    const input = { listId: targetList, name: 'Salinan', clientId: crypto.randomUUID() }
    const made = await create(path, input, people.member)
    expect(made.status).toBe(201)
    expect(await create(path, input, people.member)).toEqual(made)
    await api(people.manager, `/api/ruangtim/cards/${source.body.id}`, 'PATCH', { secret: true })
    const hiddenSource = await create(path, input, people.member)
    expect(hiddenSource.status).toBe(404)
    expect(hiddenSource.body).not.toHaveProperty('id')
    await api(people.manager, `/api/ruangtim/cards/${source.body.id}`, 'PATCH', { secret: false })
    await api(people.manager, `/api/ruangtim/rooms/${targetRoom}/members/${people.member.id}`, 'DELETE')
    expect((await create(path, input, people.member)).status).toBe(404)
    expect(await inMain(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM rt_cards WHERE name = 'Salinan'").one().n)).toBe(1)
  })

  it('validates IDs on every create/copy path before writing', async () => {
    const { roomId, listId, create } = await setup()
    const card = await create('/api/ruangtim/cards', { listId, name: 'Awal' })
    const checklist = await create(`/api/ruangtim/cards/${card.body.id}/checklists`, { name: 'Cek' })
    const item = await create(`/api/ruangtim/checklists/${checklist.body.id}/items`, { name: 'Item' })
    const paths: [string, Record<string, unknown>][] = [
      ['/api/ruangtim/cards', { listId, name: 'Baru' }],
      [`/api/ruangtim/rooms/${roomId}/lists`, { name: 'Baru' }],
      [`/api/ruangtim/cards/${card.body.id}/checklists`, { name: 'Baru' }],
      [`/api/ruangtim/checklists/${checklist.body.id}/items`, { name: 'Baru' }],
      [`/api/ruangtim/cards/${card.body.id}/copy`, { listId, name: 'Salinan' }],
      [`/api/ruangtim/checklists/${checklist.body.id}/copy`, {}],
      [`/api/ruangtim/checklist-items/${item.body.id}/copy`, {}],
    ]
    for (const [path, body] of paths) for (const clientId of [null, '', 'bad', 7]) {
      expect((await create(path, { ...body, clientId })).status).toBe(400)
    }
    expect(await inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_cards').one().n)).toBe(1)
    expect(await inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_task_creates').one().n)).toBe(0)
  })

  it('creates and reuses gray quick-create labels atomically alongside existing label IDs', async () => {
    const { people, roomId, boardPath, listId, create } = await setup()
    const label = await create(`/api/ruangtim/rooms/${roomId}/labels`, { name: 'Lama', color: 'red' })
    const input = { listId, name: 'Tugas', labelIds: [label.body.id], labelNames: [' Baru ', 'baru', 'LAMA'], clientId: crypto.randomUUID() }
    const card = await create('/api/ruangtim/cards', input)
    expect(card.status).toBe(201)
    expect(await create('/api/ruangtim/cards', input)).toEqual(card)
    const board = (await api<Board>(people.manager, boardPath)).body
    expect(board.labels).toHaveLength(2)
    expect(board.labels.find(row => row.name === 'Baru')).toMatchObject({ color: 'gray' })
    expect(board.cards[0]!.labels.sort()).toEqual(board.labels.map(row => row.id).sort())
    for (const labelNames of [null, 'x', [''], [1], ['x'.repeat(41)]]) expect((await create('/api/ruangtim/cards', { listId, name: 'Ditolak', labelNames })).status).toBe(400)
    for (let i = 0; i < 28; i++) await create(`/api/ruangtim/rooms/${roomId}/labels`, { name: `Label ${i}`, color: 'gray' })
    expect(await create(`/api/ruangtim/rooms/${roomId}/labels`, { name: 'LAMA', color: 'red' })).toEqual(label)
    expect((await create('/api/ruangtim/cards', { listId, name: 'Ditolak', labelNames: ['Tidak muat'] })).status).toBe(409)
    expect((await create('/api/ruangtim/cards', { listId, name: 'Reuse', labelNames: ['baru'] })).status).toBe(201)
    const after = (await api<Board>(people.manager, boardPath)).body
    expect(after.cards.map(row => row.name)).toEqual(['Tugas', 'Reuse'])
    expect(after.labels.some(row => row.name === 'Tidak muat')).toBe(false)
  })

  it('replays message→task without duplicate system lines or assignments and correlates only for the creator', async () => {
    const { people, roomId, listId, boardPath, create } = await setup()
    const chat = (await api<Room>(people.manager, `/api/ruangtim/rooms/${roomId}`)).body.conversationId!
    const source = await create(`/api/ruangtim/conversations/${chat}/messages`, { text: 'Tolong periksa' })
    const path = `/api/ruangtim/messages/${source.body.id}/task`
    const input = { listId, name: 'Periksa', memberIds: [people.member.id], clientId: crypto.randomUUID() }
    const card = await create(path, input)
    expect(card.status).toBe(201)
    expect(await create(path, input)).toEqual(card)
    expect((await create(path, { ...input, clientId: null })).status).toBe(400)
    const messages = (await api<MessagePage>(people.manager, `/api/ruangtim/conversations/${chat}/messages`)).body.messages
    expect(messages.filter(row => row.kind === 'system')).toHaveLength(1)
    expect((await api<Board>(people.manager, boardPath)).body.cards[0]).toMatchObject({ id: card.body.id, clientId: input.clientId })
    expect((await api<Board>(people.member, boardPath)).body.cards[0]).not.toHaveProperty('clientId')
    expect(await inMain(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM rt_notifications WHERE kind = 'assigned' AND target_id = ?", card.body.id).one().n)).toBe(1)
    const distinct = await create(path, { ...input, clientId: crypto.randomUUID() })
    expect(distinct.status).toBe(201)
    expect(distinct.body.id).not.toBe(card.body.id)
    await api(people.manager, `/api/ruangtim/rooms/${roomId}/members/${people.contributor.id}`, 'DELETE')
    expect((await create(path, input, people.contributor)).status).toBe(404)
  })

  it('replays card copies with the same attachment destination and completes interrupted object copies safely', async () => {
    const { people, listId, boardPath, create } = await setup()
    const source = await create('/api/ruangtim/cards', { listId, name: 'Sumber' })
    const uploaded = await upload(people.manager, '/api/ruangtim/files', { name: 'catatan.txt', type: 'text/plain', bytes: new TextEncoder().encode('Lampiran') }, { targetType: 'card', targetId: String(source.body.id) })
    expect(uploaded.status).toBe(201)
    const input: CardCopy = { listId, name: 'Salinan', keep: ['attachments'], position: 'bottom', clientId: crypto.randomUUID() }
    // Stop after the database commit, as if the Worker lost its response before copying R2 bytes.
    const planned = await env.DB.get(env.DB.idFromName('main')).ruangtimCopyCard(people.manager.id, source.body.id, input)
    if ('error' in planned) throw new Error(planned.error)
    expect(planned.files).toHaveLength(1)
    expect(await env.FILES.head(planned.files[0]!.to)).toBeNull()
    const path = `/api/ruangtim/cards/${source.body.id}/copy`
    const copied = await create(path, input)
    expect(copied).toEqual({ status: 201, body: { id: planned.id } })
    const object = await env.FILES.head(planned.files[0]!.to)
    expect(object).not.toBeNull()
    expect(await create(path, input)).toEqual(copied)
    expect((await env.FILES.head(planned.files[0]!.to))!.uploaded).toEqual(object!.uploaded)
    const board = (await api<Board>(people.manager, boardPath)).body
    expect(board.cards.filter(row => row.name === 'Salinan')).toHaveLength(1)
    expect(board.cards.find(row => row.id === planned.id)).toMatchObject({ clientId: input.clientId, attachments: 1 })
    expect(await inMain(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM rt_activity WHERE action = 'card.copy'").one().n)).toBe(1)
  })
})
