import { describe, expect, it } from 'vitest'
import type { Room } from './contract'
import type { ConversationSummary, DocDetail, DocVersion, FolderPage, HomeFeed, MessagePage, NotificationPage, PostDetail, PostSummary, RoomOverview } from './contract-comm'
import type { Board, CardDetail, Comment } from './contract-tasks'
import type { LiveEvent } from './realtime'
import { call, ORIGIN } from '../../../tests/helpers'
import { api, company, room, type Company, type Session } from './test-kit'
import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { lockOf } from '@/server/db'

// Phase 2: chats, announcements, documents, notifications, Beranda's sources, and what the sockets hear about them.

const doc = (text: string, ...mentions: { id: number; label: string }[]) => ({
  type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }, ...mentions.map(m => ({ type: 'mention', attrs: { id: String(m.id), label: m.label } }))] }],
})

/** A project room with Mira (Manager), Koko, and Budi; and its chat. */
async function setup() {
  const people = await company()
  const roomId = await room(people.manager, 'Renovasi', [people.contributor, people.member])
  const info = (await api<Room>(people.manager, `/api/ruangtim/rooms/${roomId}`)).body
  // Start without the "added to the room" notifications.
  for (const person of Object.values(people)) await api(person, '/api/ruangtim/notifications/read', 'POST', { all: true })
  return { people, roomId, chat: info.conversationId! }
}

const send = (who: Session, conversation: number, text: string, extra: Record<string, unknown> = {}) =>
  api<{ id: number }>(who, `/api/ruangtim/conversations/${conversation}/messages`, 'POST', { text, ...extra })
const page = (who: Session, conversation: number) => api<MessagePage>(who, `/api/ruangtim/conversations/${conversation}/messages`)
const notifications = async (who: Session) => (await api<NotificationPage>(who, '/api/ruangtim/notifications')).body

function uploadTo(session: Session, path: string, file: { name: string; type: string; bytes: Uint8Array }, fields: Record<string, string> = {}) {
  const form = new FormData()
  form.set('file', new File([file.bytes as Uint8Array<ArrayBuffer>], file.name, { type: file.type }))
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return exports.default.fetch(new Request(ORIGIN + path, { method: 'POST', headers: { Origin: ORIGIN, Cookie: session.cookie }, body: form }))
}

describe('send IDs', () => {
  it('deduplicates messages per actor, exposes IDs only to their sender, and notifies once', async () => {
    const { people, chat } = await setup()
    const clientId = crypto.randomUUID()
    const input = { clientId, mentions: [people.member.id] }
    const first = await send(people.contributor, chat, 'Sama', input)
    const retry = await send(people.contributor, chat, 'Sama', input)
    expect(first.status).toBe(201)
    expect(first.body).toMatchObject({ clientId })
    expect(retry.body).toEqual(first.body)
    const distinct = await send(people.contributor, chat, 'Sama', { clientId: crypto.randomUUID() })
    expect(distinct.body.id).not.toBe(first.body.id)
    const otherActor = await send(people.member, chat, 'Sama', { clientId })
    expect(otherActor.body.id).not.toBe(first.body.id)
    expect((await page(people.contributor, chat)).body.messages.find(row => row.id === first.body.id)).toMatchObject({ clientId })
    expect((await page(people.member, chat)).body.messages.find(row => row.id === first.body.id)).not.toHaveProperty('clientId')
    expect((await notifications(people.member)).items.filter(row => row.kind === 'mention')).toHaveLength(1)
    for (const invalid of ['', 'x', null, 12, 'a'.repeat(200)]) {
      expect((await send(people.contributor, chat, 'Tidak terkirim', { clientId: invalid })).status).toBe(400)
    }
    expect((await page(people.contributor, chat)).body.messages).toHaveLength(3)
  })

  it('checks message targets, current room access, and direct-chat activity before acknowledging retries', async () => {
    const { people, roomId, chat } = await setup()
    const clientId = crypto.randomUUID()
    const first = await send(people.member, chat, 'Awal', { clientId })
    const next = (await send(people.manager, chat, 'Balas ini')).body.id
    expect((await send(people.member, chat, 'Awal', { clientId, replyToId: next })).status).toBe(409)
    const otherRoom = await room(people.manager, 'Lain', [people.member])
    const otherChat = (await api<Room>(people.member, `/api/ruangtim/rooms/${otherRoom}`)).body.conversationId!
    expect((await send(people.member, otherChat, 'Awal', { clientId })).status).toBe(409)
    expect((await page(people.member, otherChat)).body.messages).toEqual([])
    expect((await api(people.manager, `/api/ruangtim/rooms/${roomId}/members/${people.member.id}`, 'DELETE')).status).toBe(200)
    expect((await send(people.member, chat, 'Awal', { clientId })).status).toBe(404)
    const direct = (await api<{ id: number }>(people.contributor, '/api/ruangtim/conversations', 'POST', { userId: people.member.id })).body.id
    const directId = crypto.randomUUID()
    const sent = await send(people.contributor, direct, 'Pribadi', { clientId: directId })
    expect((await send(people.contributor, direct, 'Pribadi', { clientId: directId })).body).toEqual(sent.body)
    expect((await notifications(people.member)).items.filter(row => row.kind === 'direct')).toHaveLength(1)
    expect((await api(people.owner, `/api/admin/ruangtim/members/${people.member.id}`, 'PATCH', { active: false })).status).toBe(200)
    expect((await send(people.contributor, direct, 'Pribadi', { clientId: directId })).status).toBe(409)
    expect((await send(people.member, chat, 'Awal', { clientId })).status).toBe(401)
    expect(first.body.id).toBeGreaterThan(0)
  })

  it('deduplicates comments and replies without repeating activity or notifications, and checks target access', async () => {
    const { people, roomId } = await setup()
    const post = (await api<{ id: number }>(people.manager, '/api/ruangtim/posts', 'POST', { roomId, title: 'Diskusi' })).body.id
    const path = `/api/ruangtim/posts/${post}/comments`
    const clientId = crypto.randomUUID()
    const input = { clientId, content: doc('Cek ', { id: people.member.id, label: 'Budi' }) }
    const first = await api(people.contributor, path, 'POST', input)
    expect(first.status).toBe(201)
    expect(first.body).toMatchObject({ clientId })
    const db = env.DB.get(env.DB.idFromName('main'))
    const activityCount = () => runInDurableObject(db, (_, state) => state.storage.sql.exec<{ n: number }>("SELECT count(*) AS n FROM rt_activity WHERE action = 'comment.create'").one().n)
    const activity = await activityCount()
    expect((await api(people.contributor, path, 'POST', input)).body).toEqual(first.body)
    expect(await activityCount()).toBe(activity)
    expect((await notifications(people.member)).items.filter(row => row.kind === 'mention')).toHaveLength(1)
    const replyId = crypto.randomUUID()
    const reply = { clientId: replyId, content: doc('Balas'), parentId: first.body.id }
    const sentReply = await api(people.member, path, 'POST', reply)
    expect((await api(people.member, path, 'POST', reply)).body).toEqual(sentReply.body)
    expect((await api(people.member, path, 'POST', { ...reply, parentId: null })).status).toBe(409)
    expect((await api(people.contributor, path, 'POST', { ...input, clientId: crypto.randomUUID() })).body.id).not.toBe(first.body.id)
    const own = (await api<Comment[]>(people.contributor, path)).body
    expect(own).toHaveLength(2)
    expect(own[0]).toMatchObject({ clientId })
    expect(own[0]!.replies).toHaveLength(1)
    expect(own[0]!.replies[0]).not.toHaveProperty('clientId')
    expect((await api<Comment[]>(people.member, path)).body[0]!.replies[0]).toMatchObject({ clientId: replyId })
    expect((await notifications(people.contributor)).items.filter(row => row.kind === 'reply')).toHaveLength(1)
    expect((await api(people.member, `/api/ruangtim/comments/${sentReply.body.id}`, 'DELETE')).status).toBe(200)
    expect((await api(people.member, path, 'POST', reply)).status).toBe(404)
    expect((await api<Comment[]>(people.member, path)).body[0]!.replies).toEqual([])
    const other = (await api<{ id: number }>(people.manager, '/api/ruangtim/docs', 'POST', { roomId, title: 'Lain' })).body.id
    expect((await api(people.contributor, `/api/ruangtim/docs/${other}/comments`, 'POST', input)).status).toBe(409)
    for (const invalid of ['', 'x', null, 12]) expect((await api(people.contributor, path, 'POST', { ...input, clientId: invalid })).status).toBe(400)
    expect((await api(people.manager, `/api/ruangtim/posts/${post}`, 'PATCH', { secret: true, recipientIds: [people.member.id] })).status).toBe(200)
    expect((await api(people.contributor, path, 'POST', input)).status).toBe(404)
  })

  it('keeps event occurrences separate and preserves their inline reply destination', async () => {
    const { people, roomId } = await setup()
    const startsAt = Date.UTC(2027, 0, 4, 3)
    const nextAt = startsAt + 7 * 86_400_000
    const created = await api<{ id: number }>(people.manager, '/api/ruangtim/events', 'POST', {
      roomId, title: 'Rapat', startsAt, endsAt: startsAt + 3_600_000,
      repeat: { freq: 'weekly', days: [0], until: null, count: null },
    })
    expect(created.status).toBe(201)
    const path = `/api/ruangtim/events/${created.body.id}/comments`
    const input = { clientId: crypto.randomUUID(), content: doc('Agenda ', { id: people.member.id, label: 'Budi' }) }
    const first = await api(people.contributor, `${path}?at=${startsAt}`, 'POST', input)
    expect(first.status).toBe(201)
    expect((await api(people.contributor, `${path}?at=${startsAt}`, 'POST', input)).body).toEqual(first.body)
    expect((await api(people.contributor, `${path}?at=${nextAt}`, 'POST', input)).status).toBe(409)
    expect((await api(people.contributor, `${path}?at=${startsAt + 1}`, 'POST', input)).status).toBe(400)
    expect((await api<Comment[]>(people.contributor, `${path}?at=${nextAt}`)).body).toEqual([])
    expect((await api<HomeFeed>(people.member, '/api/ruangtim/home')).body.mentions[0]!.reply).toMatchObject({
      type: 'comment', targetType: 'event', targetId: created.body.id, parentId: first.body.id, occurrenceAt: startsAt,
    })
    expect((await api(people.manager, `/api/ruangtim/comments/${first.body.id}`, 'DELETE')).status).toBe(200)
    expect((await api(people.contributor, `${path}?at=${startsAt}`, 'POST', input)).status).toBe(404)
    expect((await api<Comment[]>(people.contributor, `${path}?at=${startsAt}`)).body).toEqual([])
  })

  it('does not acknowledge or duplicate sends while the backup write lock is held', async () => {
    const { people, chat } = await setup()
    const clientId = crypto.randomUUID()
    const first = await send(people.member, chat, 'Simpan', { clientId })
    const db = env.DB.get(env.DB.idFromName('main'))
    const retry = await runInDurableObject(db, async instance => {
      const held = await lockOf(instance).acquire()
      if ('error' in held) throw new Error(held.error)
      let acknowledged = false
      const pending = (instance as unknown as typeof db).ruangtimSendMessage(people.member.id, chat, { text: 'Simpan', replyToId: null, mentions: [], clientId })
        .then(result => { acknowledged = true; return result })
      try {
        await Promise.resolve()
        expect(acknowledged).toBe(false)
      } finally { held.release() }
      return pending
    })
    expect(retry).toEqual(first.body)
    expect((await page(people.member, chat)).body.messages).toHaveLength(1)
  })
})

describe('room chat', () => {
  it('lets room members talk, reply, edit, delete, and cheer; others get 404', async () => {
    const { people, chat } = await setup()
    const first = (await send(people.member, chat, 'Makan siang bareng?')).body.id
    expect((await send(people.contributor, chat, 'Ayo', { replyToId: first })).status).toBe(201)
    expect((await send(people.admin, chat, 'Saya ikut')).status).toBe(201) // Pengelolaan sees every room
    expect((await send(people.owner, chat, 'x', { replyToId: 999999 })).status).toBe(404)

    const outsider = await room(people.owner, 'Lain')
    const other = (await api<Room>(people.owner, `/api/ruangtim/rooms/${outsider}`)).body.conversationId!
    expect((await page(people.member, other)).status).toBe(404)
    expect((await send(people.member, other, 'halo')).status).toBe(404)

    let messages = (await page(people.manager, chat)).body.messages
    expect(messages.map(message => message.text)).toEqual(['Makan siang bareng?', 'Ayo', 'Saya ikut'])
    expect(messages[1]!.replyTo).toMatchObject({ id: first, authorName: 'Budi Anggota', text: 'Makan siang bareng?' })

    expect((await api(people.contributor, `/api/ruangtim/messages/${first}`, 'PATCH', { text: 'ubah' })).status).toBe(403)
    expect((await api(people.member, `/api/ruangtim/messages/${first}`, 'PATCH', { text: 'Makan siang jam 12?' })).status).toBe(200)
    expect((await api(people.contributor, '/api/ruangtim/cheers', 'POST', { targetType: 'message', targetId: first, content: '👍' })).status).toBe(200)
    messages = (await page(people.member, chat)).body.messages
    expect(messages[0]).toMatchObject({ text: 'Makan siang jam 12?', cheers: [{ content: '👍', count: 1 }] })
    expect(messages[0]!.editedAt).not.toBeNull()

    expect((await api(people.member, `/api/ruangtim/messages/${first}`, 'DELETE')).status).toBe(200)
    messages = (await page(people.manager, chat)).body.messages
    expect(messages[0]).toMatchObject({ deleted: true, text: '', cheers: [] })
    expect(messages[1]!.replyTo).toMatchObject({ deleted: true })
  })

  it('counts unread messages per person and keeps read state', async () => {
    const { people, chat } = await setup()
    await send(people.manager, chat, 'Satu')
    const two = (await send(people.manager, chat, 'Dua')).body.id
    const unread = async (who: Session) => (await api<ConversationSummary[]>(who, '/api/ruangtim/conversations')).body.find(c => c.id === chat)!.unread
    expect(await unread(people.member)).toBe(2)
    expect(await unread(people.manager)).toBe(0)
    expect((await api(people.member, `/api/ruangtim/conversations/${chat}/read`, 'POST', { messageId: two })).status).toBe(200)
    expect(await unread(people.member)).toBe(0)
    const reads = (await page(people.manager, chat)).body.reads
    expect(reads.find(read => read.userId === people.member.id)?.lastRead).toBe(two)
    // Never backwards.
    await api(people.member, `/api/ruangtim/conversations/${chat}/read`, 'POST', { messageId: 1 })
    expect((await page(people.manager, chat)).body.reads.find(read => read.userId === people.member.id)?.lastRead).toBe(two)
  })

  it('pages back through older messages', async () => {
    const { people, chat } = await setup()
    for (let index = 1; index <= 55; index++) await send(people.manager, chat, `Pesan ${index}`)
    const newest = (await page(people.member, chat)).body
    expect(newest.messages).toHaveLength(50)
    expect(newest.hasMore).toBe(true)
    expect(newest.messages[0]!.text).toBe('Pesan 6')
    const older = (await api<MessagePage>(people.member, `/api/ruangtim/conversations/${chat}/messages?before=${newest.messages[0]!.id}`)).body
    expect(older.messages.map(message => message.text)).toEqual(['Pesan 1', 'Pesan 2', 'Pesan 3', 'Pesan 4', 'Pesan 5'])
    expect(older.hasMore).toBe(false)
  })

  it('turns a message into a card with a system line pointing at it', async () => {
    const { people, roomId, chat } = await setup()
    const board = (await api<Board>(people.member, `/api/ruangtim/rooms/${roomId}/board`)).body
    const source = (await send(people.contributor, chat, 'Tolong kirim RAB ke Bu Sari besok')).body.id
    const made = await api<{ id: number; roomId: number }>(people.member, `/api/ruangtim/messages/${source}/task`, 'POST',
      { listId: board.lists[0]!.id, name: 'Kirim RAB', memberIds: [people.contributor.id] })
    expect(made.status).toBe(201)
    const card = (await api<CardDetail>(people.member, `/api/ruangtim/cards/${made.body.id}`)).body
    expect(card.members).toEqual([people.contributor.id])
    expect(JSON.stringify(card.description)).toContain('Tolong kirim RAB')
    const messages = (await page(people.manager, chat)).body.messages
    expect(messages.at(-1)).toMatchObject({ kind: 'system', ref: { type: 'card', id: made.body.id, name: 'Kirim RAB' }, replyTo: { id: source } })
    expect((await notifications(people.contributor)).items.map(item => item.kind)).toContain('assigned')
  })
})

describe('direct chats', () => {
  it('are visible only to their two people, never to Pengelolaan', async () => {
    const { people } = await setup()
    const opened = await api<{ id: number }>(people.member, '/api/ruangtim/conversations', 'POST', { userId: people.contributor.id })
    expect(opened.status).toBe(200)
    const again = await api<{ id: number }>(people.contributor, '/api/ruangtim/conversations', 'POST', { userId: people.member.id })
    expect(again.body.id).toBe(opened.body.id)
    const id = opened.body.id
    expect((await send(people.member, id, 'Rahasia kecil')).status).toBe(201)
    expect((await page(people.contributor, id)).body.messages[0]!.text).toBe('Rahasia kecil')
    for (const outsider of [people.owner, people.admin, people.manager]) {
      expect((await page(outsider, id)).status).toBe(404)
      expect((await send(outsider, id, 'intip')).status).toBe(404)
    }
    const list = (await api<ConversationSummary[]>(people.contributor, '/api/ruangtim/conversations')).body
    expect(list.find(chat => chat.id === id)).toMatchObject({ kind: 'direct', title: 'Budi Anggota', unread: 1, last: { text: 'Rahasia kecil' } })
    expect((await api<ConversationSummary[]>(people.owner, '/api/ruangtim/conversations')).body.some(chat => chat.id === id)).toBe(false)
    const told = await notifications(people.contributor)
    expect(told.items[0]).toMatchObject({ kind: 'direct', link: `/app/pesan/${id}` })
    expect((await api(people.member, '/api/ruangtim/conversations', 'POST', { userId: people.member.id })).status).toBe(400)
  })

  it('stores files and voice notes; only the two people can download them', async () => {
    const { people } = await setup()
    const id = (await api<{ id: number }>(people.member, '/api/ruangtim/conversations', 'POST', { userId: people.contributor.id })).body.id
    const voice = await uploadTo(people.member, `/api/ruangtim/conversations/${id}/files`, { name: 'rekaman.webm', type: 'audio/webm;codecs=opus', bytes: new Uint8Array([26, 69, 223, 163, 1, 2, 3]) }, { voice: '1' })
    expect(voice.status).toBe(201)
    const message = (await page(people.contributor, id)).body.messages[0]!
    expect(message).toMatchObject({ kind: 'voice', file: { kind: 'audio', mimeType: 'audio/webm' } })
    const fileId = message.file!.id
    const download = await call(`/api/ruangtim/files/${fileId}`, { cookie: people.contributor.cookie })
    expect(download.status).toBe(200)
    expect(download.headers.get('content-type')).toBe('audio/webm')
    expect((await call(`/api/ruangtim/files/${fileId}`, { cookie: people.owner.cookie })).status).toBe(404)
    // A voice note must be audio.
    const fake = await uploadTo(people.member, `/api/ruangtim/conversations/${id}/files`, { name: 'x.txt', type: 'text/plain', bytes: new Uint8Array([1]) }, { voice: '1' })
    expect(fake.status).toBe(400)
    // Deleting the message removes the file.
    expect((await api(people.member, `/api/ruangtim/messages/${message.id}`, 'DELETE')).status).toBe(200)
    expect((await call(`/api/ruangtim/files/${fileId}`, { cookie: people.contributor.cookie })).status).toBe(404)
  })
})

describe('announcements', () => {
  it('go to the room members by default, track who read them, and take comments', async () => {
    const { people, roomId } = await setup()
    expect((await api(people.member, '/api/ruangtim/posts', 'POST', { roomId, title: '' })).status).toBe(400)
    const created = await api<{ id: number }>(people.manager, '/api/ruangtim/posts', 'POST', {
      roomId, title: 'Libur 25 Des', body: doc('Kantor tutup.'), close: { kind: 'days', days: 3 },
    })
    expect(created.status).toBe(201)
    const id = created.body.id
    let post = (await api<PostDetail>(people.member, `/api/ruangtim/posts/${id}`)).body
    expect(post).toMatchObject({ title: 'Libur 25 Des', recipients: 2, unread: true, closed: false, allowed: { edit: false, comment: true } })
    expect(post.recipientIds.sort()).toEqual([people.contributor.id, people.member.id].sort())
    expect((await notifications(people.member)).items[0]).toMatchObject({ kind: 'post', link: `/app/ruang/${roomId}/pengumuman/${id}` })

    const feed = (await api<HomeFeed>(people.member, '/api/ruangtim/home')).body
    expect(feed.posts.map(line => line.id)).toEqual([id])
    expect((await api(people.member, `/api/ruangtim/posts/${id}/read`, 'POST')).status).toBe(200)
    post = (await api<PostDetail>(people.manager, `/api/ruangtim/posts/${id}`)).body
    expect(post.readers.find(reader => reader.id === people.member.id)?.readAt).not.toBeNull()
    expect((await api<HomeFeed>(people.member, '/api/ruangtim/home')).body.posts).toEqual([])

    expect((await api(people.member, `/api/ruangtim/posts/${id}`, 'PATCH', { title: 'X' })).status).toBe(403)
    expect((await api(people.contributor, `/api/ruangtim/posts/${id}`, 'PATCH', { closed: true })).status).toBe(200)
    const list = (await api<PostSummary[]>(people.member, `/api/ruangtim/rooms/${roomId}/posts`)).body
    expect(list[0]).toMatchObject({ id, closed: true })

    expect((await api(people.member, `/api/ruangtim/posts/${id}/comments`, 'POST', { content: doc('Siap') })).status).toBe(201)
    const comments = (await api<Comment[]>(people.manager, `/api/ruangtim/posts/${id}/comments`)).body
    expect(comments).toHaveLength(1)
    expect((await notifications(people.manager)).items[0]).toMatchObject({ kind: 'comment' })
  })

  it('keeps a secret announcement to its recipients, its author, and Pengelolaan', async () => {
    const { people, roomId } = await setup()
    const id = (await api<{ id: number }>(people.manager, '/api/ruangtim/posts', 'POST', { roomId, title: 'Gaji', recipientIds: [people.contributor.id], secret: true })).body.id
    expect((await api(people.contributor, `/api/ruangtim/posts/${id}`)).status).toBe(200)
    expect((await api(people.owner, `/api/ruangtim/posts/${id}`)).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/posts/${id}`)).status).toBe(404)
    expect((await api(people.member, `/api/ruangtim/posts/${id}/comments`)).status).toBe(404)
    expect((await api<PostSummary[]>(people.member, `/api/ruangtim/rooms/${roomId}/posts`)).body).toEqual([])
    expect((await api(people.member, '/api/ruangtim/cheers', 'POST', { targetType: 'post', targetId: id, content: '👍' })).status).toBe(404)
  })

  it('can start from a chat message', async () => {
    const { people, roomId, chat } = await setup()
    const source = (await send(people.member, chat, 'Vendor A telat kirim material')).body.id
    const id = (await api<{ id: number }>(people.contributor, '/api/ruangtim/posts', 'POST', { roomId, title: 'Isu vendor A', sourceMessageId: source })).body.id
    expect((await api<PostDetail>(people.member, `/api/ruangtim/posts/${id}`)).body.sourceMessageId).toBe(source)
    expect((await page(people.member, chat)).body.messages.at(-1)).toMatchObject({ kind: 'system', ref: { type: 'post', id } })
  })
})

describe('documents and files', () => {
  it('keeps folders, documents with versions, and files; secret documents stay with their author', async () => {
    const { people, roomId } = await setup()
    const folder = (await api<{ id: number }>(people.member, '/api/ruangtim/folders', 'POST', { roomId, name: 'Kontrak' })).body.id
    const sub = (await api<{ id: number }>(people.member, '/api/ruangtim/folders', 'POST', { roomId, parentId: folder, name: '2026' })).body.id
    expect((await api(people.member, `/api/ruangtim/folders/${folder}`, 'PATCH', { parentId: sub })).status).toBe(409)

    const id = (await api<{ id: number }>(people.member, '/api/ruangtim/docs', 'POST', { roomId, folderId: folder, title: 'SOP gudang', body: doc('Versi 1') })).body.id
    expect((await api(people.member, `/api/ruangtim/docs/${id}`, 'PATCH', { body: doc('Versi 2') })).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/docs/${id}`, 'PATCH', { title: 'SOP gudang baru' })).status).toBe(200)
    const versions = (await api<DocVersion[]>(people.contributor, `/api/ruangtim/docs/${id}/versions`)).body
    expect(versions.map(version => version.title)).toEqual(['SOP gudang', 'SOP gudang'])
    const first = (await api<{ body: unknown }>(people.contributor, `/api/ruangtim/docs/${id}/versions/${versions.at(-1)!.id}`)).body
    expect(JSON.stringify(first.body)).toContain('Versi 1')
    const detail = (await api<DocDetail>(people.contributor, `/api/ruangtim/docs/${id}`)).body
    expect(detail).toMatchObject({ title: 'SOP gudang baru', path: [{ id: folder, name: 'Kontrak' }], allowed: { edit: true } })

    const pdf = await uploadTo(people.member, '/api/ruangtim/files', { name: 'kontrak.pdf', type: 'application/pdf', bytes: new Uint8Array([37, 80, 68, 70]) }, { targetType: 'folder', targetId: String(folder) })
    expect(pdf.status).toBe(201)
    const listing = (await api<FolderPage>(people.contributor, `/api/ruangtim/rooms/${roomId}/docs?folder=${folder}`)).body
    expect(listing.entries.map(entry => `${entry.type}:${entry.name}`)).toEqual(['folder:2026', 'doc:SOP gudang baru', 'file:kontrak.pdf'])
    expect(listing.path).toEqual([])

    expect((await api(people.member, `/api/ruangtim/docs/${id}`, 'PATCH', { secret: true })).status).toBe(200)
    expect((await api(people.contributor, `/api/ruangtim/docs/${id}`)).status).toBe(404)
    expect((await api(people.owner, `/api/ruangtim/docs/${id}`)).status).toBe(200)
    expect((await api<FolderPage>(people.contributor, `/api/ruangtim/rooms/${roomId}/docs?folder=${folder}`)).body.entries.some(entry => entry.type === 'doc')).toBe(false)

    const outsider = await room(people.owner, 'Lain')
    expect((await api(people.member, `/api/ruangtim/rooms/${outsider}/docs`)).status).toBe(404)
    expect((await api(people.member, '/api/ruangtim/folders', 'POST', { roomId: outsider, name: 'X' })).status).toBe(404)
  })
})

describe('notifications and Beranda', () => {
  it('keeps a newer notification unread and sets a reaction only once across repeated intents', async () => {
    const { people, roomId } = await setup()
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    const create = (name: string) => api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name, memberIds: [people.member.id] })
    const first = await create('Denah')
    const { through } = await notifications(people.member)
    await create('Brief')
    const path = '/api/ruangtim/notifications/read'
    expect((await api(people.member, path, 'POST', { all: true, through: -1 })).status).toBe(400)
    await api(people.member, path, 'POST', { all: true, through })
    const page = await notifications(people.member)
    expect(page.unread).toBe(1)
    expect(page.items[0]).toMatchObject({ read: false, text: expect.stringContaining('Brief') })
    const set = (on: unknown) => api(people.member, '/api/ruangtim/cheers', 'POST', { targetType: 'card', targetId: first.body.id, content: 'Bagus', on })
    expect((await set('yes')).status).toBe(400)
    for (const on of [true, true, false, false]) expect((await set(on)).body).toEqual({ on })
    expect((await notifications(people.manager)).items.filter(n => n.kind === 'cheer')).toHaveLength(1)
  })
  it('tells people about assignments, mentions, replies, and cheers, unless they turned a kind off', async () => {
    const { people, roomId } = await setup()
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    const card = (await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Denah', memberIds: [people.member.id] })).body.id
    let mine = await notifications(people.member)
    expect(mine.items[0]).toMatchObject({ kind: 'assigned', text: 'Mira Manager menambahkanmu ke “Denah”', link: `/app/ruang/${roomId}/tugas?kartu=${card}`, read: false })
    expect(mine.unread).toBe(1)

    const comment = (await api<{ id: number }>(people.contributor, `/api/ruangtim/cards/${card}/comments`, 'POST', { content: doc('Cek ', { id: people.member.id, label: 'Budi' }) })).body.id
    mine = await notifications(people.member)
    expect(mine.items[0]).toMatchObject({ kind: 'mention' })
    const feed = (await api<HomeFeed>(people.member, '/api/ruangtim/home')).body
    expect(feed.mentions[0]).toMatchObject({ kind: 'mention', reply: { type: 'comment', targetType: 'card', targetId: card, parentId: comment } })
    // Answering inline clears it from Beranda.
    expect((await api(people.member, `/api/ruangtim/cards/${card}/comments`, 'POST', { content: doc('Siap'), parentId: comment })).status).toBe(201)
    expect((await api<HomeFeed>(people.member, '/api/ruangtim/home')).body.mentions).toEqual([])
    expect((await notifications(people.contributor)).items[0]).toMatchObject({ kind: 'reply' })

    await api(people.member, '/api/ruangtim/me/prefs', 'PATCH', { muted: ['cheer'] })
    await api(people.contributor, '/api/ruangtim/cheers', 'POST', { targetType: 'comment', targetId: comment, content: '🔥' })
    await api(people.manager, '/api/ruangtim/cheers', 'POST', { targetType: 'comment', targetId: comment, content: '👍' })
    expect((await notifications(people.contributor)).items[0]).toMatchObject({ kind: 'cheer', text: 'Mira Manager memberi 👍 untuk “Denah”' })

    expect((await api(people.member, '/api/ruangtim/notifications/read', 'POST', { all: true })).status).toBe(200)
    expect((await notifications(people.member)).unread).toBe(0)
  })

  it('hides notifications about items the person can no longer see', async () => {
    const { people, roomId } = await setup()
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    await api(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Denah', memberIds: [people.member.id] })
    expect((await notifications(people.member)).items.map(item => item.kind)).toEqual(['assigned', 'room'])
    expect((await api(people.manager, `/api/ruangtim/rooms/${roomId}/members/${people.member.id}`, 'DELETE')).status).toBe(200)
    expect((await notifications(people.member)).items).toHaveLength(0)
  })

  it('marks everything done without touching tasks, and summarises a room', async () => {
    const { people, roomId, chat } = await setup()
    await api(people.manager, '/api/ruangtim/posts', 'POST', { roomId, title: 'Rapat Jumat' })
    await send(people.manager, chat, 'Halo semua')
    let feed = (await api<HomeFeed>(people.member, '/api/ruangtim/home')).body
    expect(feed.posts).toHaveLength(1)
    expect(feed.chats.map(line => line.id)).toEqual([chat])
    expect((await api(people.member, '/api/ruangtim/home/done', 'POST')).status).toBe(200)
    feed = (await api<HomeFeed>(people.member, '/api/ruangtim/home')).body
    expect(feed.posts).toEqual([])
    const overview = (await api<RoomOverview>(people.member, `/api/ruangtim/rooms/${roomId}/summary`)).body
    expect(overview).toMatchObject({ lastMessage: { authorName: 'Mira Manager', text: 'Halo semua' }, unreadChat: 1, post: { title: 'Rapat Jumat' } })
  })
})

describe('live events for communication', () => {
  async function listen(session: Session) {
    const response = await call('/api/ruangtim/live', { cookie: session.cookie, headers: { Upgrade: 'websocket', Origin: ORIGIN } })
    const ws = response.webSocket!
    ws.accept()
    const events: LiveEvent[] = []
    ws.addEventListener('message', event => { events.push(JSON.parse(String(event.data)) as LiveEvent) })
    return { ws, events }
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 50))

  it('tells only the two people about a direct message, and the recipient about their notifications', async () => {
    const { people }: { people: Company } = await setup()
    const id = (await api<{ id: number }>(people.member, '/api/ruangtim/conversations', 'POST', { userId: people.contributor.id })).body.id
    const sockets = { member: await listen(people.member), contributor: await listen(people.contributor), owner: await listen(people.owner) }
    await settle()
    await send(people.member, id, 'Halo')
    await settle()
    expect(sockets.contributor.events).toContainEqual({ t: 'conversation', id, roomId: null })
    expect(sockets.contributor.events).toContainEqual({ t: 'notifications', unread: 1 })
    expect(sockets.member.events).toContainEqual({ t: 'conversation', id, roomId: null })
    expect(sockets.owner.events.filter(event => event.t === 'conversation' || event.t === 'notifications')).toEqual([])
    for (const socket of Object.values(sockets)) socket.ws.close()
  })

  it('tells nobody outside a secret announcement about it', async () => {
    const { people, roomId } = await setup()
    const member = await listen(people.member)
    const contributor = await listen(people.contributor)
    await settle()
    await api(people.manager, '/api/ruangtim/posts', 'POST', { roomId, title: 'Gaji', recipientIds: [people.contributor.id], secret: true })
    await settle()
    expect(member.events.filter(event => event.t === 'room' || event.t === 'notifications')).toEqual([])
    expect(contributor.events).toContainEqual({ t: 'room', roomId, what: 'posts' })
    member.ws.close()
    contributor.ws.close()
  })
})
