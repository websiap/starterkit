// Chats (SPEC "Chat Grup and Pesan pribadi"): one conversation per room, one per pair of people. Text with mentions,
// replies, files and voice notes, edits, deletes ("Pesan dihapus"), cheers, read state and unread counts, and
// "Jadikan tugas" with a system line pointing at the new card. Direct chats are visible to their two people only.
// Runs inside the Durable Object.
import { can } from './access'
import { logActivity } from './activity'
import { insertCard, listRow, setCardLabels, setCardMembers } from './boards'
import { cheersFor } from './cheers'
import type { Failure, Ok } from './contract'
import { recordCreate, replayCreate } from './task-creates'
import { COMM_LIMITS, type ConversationSummary, type Message, type MessageFileInput, type MessageInput, type MessagePage, type MessageTaskInput } from './contract-comm'
import { fileKind, type FileInfo } from './contract-tasks'
import { filesById } from './files'
import { notify, readNotificationsOf } from './notifications'
import type { Person } from './person'
import { changed } from './realtime'
import { richFromText } from './richtext'
import { asPerson, cardScope, forbidden, isFailure, roomPeople, writableRoom, type Storage } from './scope'
import { cardLink, conversationLink, conversationScope, messageNotFound, messageScope, roomAudience, type ConversationScope } from './targets'

/** Creates a room's conversation (with the room). */
export function createRoomConversation(sql: SqlStorage, roomId: number, at: number) {
  sql.exec("INSERT OR IGNORE INTO rt_conversations (kind, room_id, created_at) VALUES ('room', ?, ?)", roomId, at)
}

export const roomConversationId = (sql: SqlStorage, roomId: number) =>
  sql.exec<{ id: number }>("SELECT id FROM rt_conversations WHERE kind = 'room' AND room_id = ?", roomId).toArray()[0]?.id ?? null

/** People a conversation's messages may mention and notify. */
function audienceOf(sql: SqlStorage, chat: ConversationScope): number[] {
  if (chat.room) return roomAudience(sql, chat.room.id)
  return [chat.conversation.user_a, chat.conversation.user_b].filter((id): id is number => id !== null)
}

const lastReadOf = (sql: SqlStorage, conversationId: number, userId: number) =>
  sql.exec<{ id: number }>('SELECT last_read_message_id AS id FROM rt_reads WHERE conversation_id = ? AND user_id = ?', conversationId, userId).toArray()[0]?.id ?? 0

function markRead(sql: SqlStorage, conversationId: number, userId: number, messageId: number) {
  sql.exec(`INSERT INTO rt_reads (conversation_id, user_id, last_read_message_id) VALUES (?, ?, ?)
    ON CONFLICT(conversation_id, user_id) DO UPDATE SET last_read_message_id = max(last_read_message_id, excluded.last_read_message_id)`, conversationId, userId, messageId)
}

// ---- Lists ----

type SummaryRow = {
  id: number; kind: 'room' | 'direct'; room_id: number | null; room_name: string | null; other_id: number | null; other_name: string | null
  last_text: string | null; last_kind: string | null; last_deleted: number | null; last_author: number | null; last_author_name: string | null; last_at: number | null; unread: number
}

/** My conversations: the chats of the rooms I belong to (chat on, not archived) and my direct chats, newest first. */
export function listConversations(storage: Storage, userId: number): ConversationSummary[] | Failure {
  return asPerson(storage, userId, person => conversationsOf(storage.sql, person))
}

export function conversationsOf(sql: SqlStorage, person: Person): ConversationSummary[] {
  {
    const rows = sql.exec<SummaryRow>(`SELECT c.id, c.kind, c.room_id, r.name AS room_name,
        CASE WHEN c.user_a = ?1 THEN c.user_b ELSE c.user_a END AS other_id, om.full_name AS other_name,
        lm.body_text AS last_text, lm.kind AS last_kind, lm.deleted_at AS last_deleted, lm.author_id AS last_author, am.full_name AS last_author_name, lm.created_at AS last_at,
        (SELECT count(*) FROM rt_messages x WHERE x.conversation_id = c.id AND x.deleted_at IS NULL AND (x.author_id IS NULL OR x.author_id != ?1)
          AND x.id > coalesce((SELECT last_read_message_id FROM rt_reads WHERE conversation_id = c.id AND user_id = ?1), 0)) AS unread
      FROM rt_conversations c
      LEFT JOIN rt_rooms r ON r.id = c.room_id
      LEFT JOIN rt_members om ON om.user_id = CASE WHEN c.user_a = ?1 THEN c.user_b ELSE c.user_a END
      LEFT JOIN rt_messages lm ON lm.id = (SELECT max(id) FROM rt_messages WHERE conversation_id = c.id)
      LEFT JOIN rt_members am ON am.user_id = lm.author_id
      WHERE (c.kind = 'direct' AND (c.user_a = ?1 OR c.user_b = ?1) AND lm.id IS NOT NULL)
        OR (c.kind = 'room' AND r.archived_at IS NULL AND EXISTS (SELECT 1 FROM json_each(r.features) WHERE value = 'chat')
          AND EXISTS (SELECT 1 FROM rt_room_members rm WHERE rm.room_id = c.room_id AND rm.user_id = ?1))
      ORDER BY coalesce(lm.created_at, c.created_at) DESC`, person.id).toArray()
    return rows.map(row => ({
      id: row.id, kind: row.kind, roomId: row.room_id,
      title: row.kind === 'room' ? row.room_name ?? 'Ruang' : row.other_name ?? 'Mantan anggota',
      other: row.kind === 'direct' && row.other_id !== null ? { id: row.other_id, fullName: row.other_name ?? 'Mantan anggota' } : null,
      last: row.last_at === null ? null : {
        text: row.last_deleted ? 'Pesan dihapus' : row.last_kind === 'voice' ? '🎙 Pesan suara' : row.last_kind === 'file' && !row.last_text ? '📎 Berkas' : row.last_text ?? '',
        authorName: row.last_author_name, at: row.last_at, mine: row.last_author === person.id,
      },
      unread: row.unread,
    }))
  }
}

/** Opens (or creates) my direct chat with `otherId`. */
export function openDirect(storage: Storage, userId: number, otherId: number): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    if (otherId === person.id) return { error: 'Pilih orang lain.', status: 400 }
    const other = storage.sql.exec('SELECT 1 FROM rt_members m JOIN users ON users.id = m.user_id WHERE m.user_id = ? AND users.active = 1', otherId).toArray()
    if (!other.length) return { error: 'Orang ini tidak ditemukan.', status: 404 }
    const [a, b] = person.id < otherId ? [person.id, otherId] : [otherId, person.id]
    const found = storage.sql.exec<{ id: number }>("SELECT id FROM rt_conversations WHERE kind = 'direct' AND user_a = ? AND user_b = ?", a, b).toArray()[0]
    if (found) return { id: found.id }
    return storage.sql.exec<{ id: number }>("INSERT INTO rt_conversations (kind, user_a, user_b, created_at) VALUES ('direct', ?, ?, ?) RETURNING id", a, b, Date.now()).one()
  })
}

// ---- Messages ----

type MessageRow = {
  id: number; client_id: string | null; kind: Message['kind']; body_text: string; author_id: number | null; author_name: string | null; created_at: number; edited_at: number | null
  deleted_at: number | null; reply_to_id: number | null; file_id: number | null; ref_type: 'card' | 'post' | null; ref_id: number | null
  reply_text: string | null; reply_author: string | null; reply_deleted: number | null; reply_kind: string | null
}

const MESSAGE_SELECT = `SELECT m.id, m.client_id, m.kind, m.body_text, m.author_id, a.full_name AS author_name, m.created_at, m.edited_at, m.deleted_at, m.reply_to_id, m.file_id,
    m.ref_type, m.ref_id, r.body_text AS reply_text, ra.full_name AS reply_author, r.deleted_at AS reply_deleted, r.kind AS reply_kind
  FROM rt_messages m LEFT JOIN rt_members a ON a.user_id = m.author_id
  LEFT JOIN rt_messages r ON r.id = m.reply_to_id LEFT JOIN rt_members ra ON ra.user_id = r.author_id`

function messagesOf(sql: SqlStorage, rows: MessageRow[], viewerId: number): Message[] {
  const live = rows.filter(row => row.deleted_at === null)
  const cheers = cheersFor(sql, 'message', live.map(row => row.id), viewerId)
  const files = filesById(sql, live.map(row => row.file_id).filter((id): id is number => id !== null), viewerId)
  const mentions = new Map<number, number[]>()
  if (live.length) {
    for (const row of sql.exec<{ source_id: number; user_id: number }>(`SELECT source_id, user_id FROM rt_mentions WHERE source_type = 'message'
      AND source_id IN (${live.map(() => '?').join(', ')})`, ...live.map(row => row.id)).toArray()) {
      mentions.set(row.source_id, [...(mentions.get(row.source_id) ?? []), row.user_id])
    }
  }
  return rows.map(row => {
    const deleted = row.deleted_at !== null
    return {
      id: row.id, ...(row.author_id === viewerId && row.client_id ? { clientId: row.client_id } : {}), kind: row.kind, text: deleted ? '' : row.body_text,
      author: row.author_id === null ? null : { id: row.author_id, fullName: row.author_name ?? 'Mantan anggota' },
      createdAt: row.created_at, editedAt: row.edited_at, deleted,
      replyTo: row.reply_to_id === null ? null : {
        id: row.reply_to_id, authorName: row.reply_author, deleted: row.reply_deleted !== null,
        text: row.reply_deleted !== null ? '' : row.reply_kind === 'voice' ? '🎙 Pesan suara' : row.reply_text || '📎 Berkas',
      },
      file: deleted || row.file_id === null ? null : files.get(row.file_id) ?? null,
      ref: deleted ? null : refOf(sql, row),
      mentions: deleted ? [] : mentions.get(row.id) ?? [],
      cheers: deleted ? [] : cheers.get(row.id) ?? [],
      mine: row.author_id === viewerId,
    }
  })
}

/** What a system line points at; a card or post that is gone, or now hidden, shows only its name. */
function refOf(sql: SqlStorage, row: MessageRow): Message['ref'] {
  if (!row.ref_type || row.ref_id === null) return null
  const found = sql.exec<{ name: string; room_id: number }>(row.ref_type === 'card' ? 'SELECT name, room_id FROM rt_cards WHERE id = ?' : 'SELECT title AS name, room_id FROM rt_posts WHERE id = ?', row.ref_id).toArray()[0]
  return found ? { type: row.ref_type, id: row.ref_id, name: found.name, roomId: found.room_id } : null
}

/** A page of messages, oldest first: the newest ones, or those before `before`. Opening the newest page marks it read. */
export function messagePage(storage: Storage, userId: number, conversationId: number, before: number | null): MessagePage | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const chat = conversationScope(sql, person, conversationId)
    if (isFailure(chat)) return chat
    const rows = sql.exec<MessageRow>(`${MESSAGE_SELECT} WHERE m.conversation_id = ? ${before ? 'AND m.id < ?' : ''} ORDER BY m.id DESC LIMIT ?`,
      ...[conversationId, ...(before ? [before] : []), COMM_LIMITS.messagesPage + 1]).toArray()
    const hasMore = rows.length > COMM_LIMITS.messagesPage
    const page = rows.slice(0, COMM_LIMITS.messagesPage).reverse()
    const people = new Set(audienceOf(sql, chat))
    const reads = sql.exec<{ user_id: number; full_name: string; last_read_message_id: number }>(`SELECT r.user_id, m.full_name, r.last_read_message_id FROM rt_reads r
      JOIN rt_members m ON m.user_id = r.user_id WHERE r.conversation_id = ? AND r.user_id != ?`, conversationId, person.id).toArray()
      .filter(read => people.has(read.user_id))
    return {
      conversation: { id: conversationId, kind: chat.conversation.kind, roomId: chat.room?.id ?? null, title: chat.title, other: chat.other, readOnly: chat.readOnly },
      messages: messagesOf(sql, page, person.id), hasMore,
      reads: reads.map(read => ({ userId: read.user_id, fullName: read.full_name, lastRead: read.last_read_message_id })),
      myLastRead: lastReadOf(sql, conversationId, person.id),
    }
  })
}

/** Checks a reply target: a message of the same conversation that is not deleted. */
function replyTarget(sql: SqlStorage, conversationId: number, replyToId: number | null): Failure | null {
  if (replyToId === null) return null
  const ok = sql.exec('SELECT 1 FROM rt_messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL', replyToId, conversationId).toArray().length
  return ok ? null : messageNotFound
}

function writableChat(sql: SqlStorage, person: Person, conversationId: number): ConversationScope | Failure {
  const chat = conversationScope(sql, person, conversationId)
  if (isFailure(chat)) return chat
  if (chat.readOnly) return { error: chat.room ? 'Chat ruang ini tidak bisa dipakai saat ini.' : 'Orang ini sudah tidak aktif.', status: 409 }
  return chat
}

/** After a new message: the sender has read it, the others hear about it, mentions and direct chats notify. */
function afterSend(sql: SqlStorage, person: Person, chat: ConversationScope, messageId: number, text: string, mentions: number[], at: number) {
  const conversation = chat.conversation
  sql.exec('UPDATE rt_conversations SET last_message_at = ? WHERE id = ?', at, conversation.id)
  markRead(sql, conversation.id, person.id, messageId)
  // Writing in a chat answers what I was told about it.
  const answered = sql.exec(`UPDATE rt_notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND target_type = 'message'
    AND target_id IN (SELECT id FROM rt_messages WHERE conversation_id = ?) RETURNING id`, at, person.id, conversation.id).toArray().length
  if (answered) changed(sql, { t: 'notifications', userId: person.id })
  const allowed = new Set(audienceOf(sql, chat))
  const mentioned = [...new Set(mentions)].filter(id => allowed.has(id))
  for (const id of mentioned) sql.exec("INSERT OR IGNORE INTO rt_mentions (source_type, source_id, user_id) VALUES ('message', ?, ?)", messageId, id)
  const where = chat.room ? `Chat ${chat.room.name}` : 'pesan pribadi'
  notify(sql, { kind: 'mention', userIds: mentioned, actorId: person.id, targetType: 'message', targetId: messageId, roomId: chat.room?.id ?? null,
    link: conversationLink(conversation), summary: { name: where, text: text.slice(0, 140) } }, at)
  if (!chat.room) {
    const otherId = conversation.user_a === person.id ? conversation.user_b : conversation.user_a
    if (!mentioned.includes(otherId ?? 0)) {
      notify(sql, { kind: 'direct', userIds: [otherId], actorId: person.id, targetType: 'message', targetId: messageId, roomId: null,
        link: conversationLink(conversation), summary: { name: 'pesan pribadi', text: text.slice(0, 140) } }, at)
    }
  }
  changed(sql, { t: 'conversation', id: conversation.id })
}

export function sendMessage(storage: Storage, userId: number, conversationId: number, input: MessageInput): { id: number; clientId?: string } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const chat = writableChat(sql, person, conversationId)
    if (isFailure(chat)) return chat
    const reply = replyTarget(sql, conversationId, input.replyToId)
    if (reply) return reply
    if (input.clientId) {
      const prior = sql.exec<{ id: number; conversation_id: number; reply_to_id: number | null }>('SELECT id, conversation_id, reply_to_id FROM rt_messages WHERE author_id = ? AND client_id = ?', person.id, input.clientId).toArray()[0]
      if (prior) return prior.conversation_id === conversationId && prior.reply_to_id === input.replyToId
        ? { id: prior.id, clientId: input.clientId } : { error: 'ID pengiriman sudah dipakai untuk tujuan lain.', status: 409 }
    }
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_messages (conversation_id, author_id, kind, body_text, reply_to_id, created_at, client_id)
      VALUES (?, ?, 'text', ?, ?, ?, ?) RETURNING id`, conversationId, person.id, input.text, input.replyToId, at, input.clientId ?? null).one().id
    afterSend(sql, person, chat, id, input.text, input.mentions, at)
    return { id, ...(input.clientId ? { clientId: input.clientId } : {}) }
  })
}

const MB = 1024 * 1024
const maxUploadBytes = (sql: SqlStorage) => {
  const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'ruangtim.maxUploadMb'").toArray()[0]
  return (row ? Number(JSON.parse(row.value)) : 25) * MB
}

/** Before a file or voice note: where its key goes (`rooms/<id>` or `conversations/<id>`) and the size limit. */
export function prepareMessageUpload(storage: Storage, userId: number, conversationId: number): { prefix: string; maxBytes: number } | Failure {
  return asPerson(storage, userId, person => {
    const chat = writableChat(storage.sql, person, conversationId)
    if (isFailure(chat)) return chat
    return { prefix: chat.room ? `rooms/${chat.room.id}` : `conversations/${conversationId}`, maxBytes: maxUploadBytes(storage.sql) }
  })
}

export type StoredMessageFile = { key: string; name: string; mimeType: string; size: number }

/** After the object is in R2: the message with its file (checked again, in the write). */
export function sendFileMessage(storage: Storage, userId: number, conversationId: number, input: MessageFileInput, object: StoredMessageFile): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const chat = writableChat(sql, person, conversationId)
    if (isFailure(chat)) return chat
    const reply = replyTarget(sql, conversationId, input.replyToId)
    if (reply) return reply
    const kind = fileKind(object.mimeType, object.name)
    if (input.voice && kind !== 'audio') return { error: 'Pesan suara harus berupa rekaman audio.', status: 400 }
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_messages (conversation_id, author_id, kind, body_text, reply_to_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?) RETURNING id`, conversationId, person.id, input.voice ? 'voice' : 'file', input.text, input.replyToId, at).one().id
    const fileId = sql.exec<{ id: number }>(`INSERT INTO rt_files (room_id, key, name, kind, mime_type, size, target_type, target_id, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'message', ?, ?, ?, ?) RETURNING id`, chat.room?.id ?? null, object.key, object.name, kind, object.mimeType, object.size, id, person.id, at, at).one().id
    sql.exec('UPDATE rt_messages SET file_id = ? WHERE id = ?', fileId, id)
    afterSend(sql, person, chat, id, input.text || (input.voice ? '🎙 Pesan suara' : `📎 ${object.name}`), [], at)
    return { id }
  })
}

/** Edits my text message, or deletes my message (null): it stays as "Pesan dihapus", its file and cheers go. */
export function changeMessage(storage: Storage, userId: number, messageId: number, text: string | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = messageScope(sql, person, messageId)
    if (isFailure(scope)) return scope
    if (scope.message.author_id !== person.id || scope.message.kind === 'system') return forbidden
    if (scope.chat.readOnly) return { error: 'Percakapan ini hanya bisa dibaca.', status: 409 }
    const at = Date.now()
    if (text === null) {
      sql.exec('UPDATE rt_messages SET deleted_at = ? WHERE id = ?', at, messageId)
      sql.exec("UPDATE rt_files SET deleted_at = ? WHERE target_type = 'message' AND target_id = ? AND deleted_at IS NULL", at, messageId)
      sql.exec("DELETE FROM rt_cheers WHERE primary_type = 'message' AND primary_id = ?", messageId)
      sql.exec("DELETE FROM rt_mentions WHERE source_type = 'message' AND source_id = ?", messageId)
      sql.exec("DELETE FROM rt_notifications WHERE target_type = 'message' AND target_id = ?", messageId)
    } else {
      if (scope.message.kind !== 'text' && scope.message.kind !== 'file') return forbidden
      sql.exec('UPDATE rt_messages SET body_text = ?, edited_at = ? WHERE id = ?', text, at, messageId)
    }
    changed(sql, { t: 'conversation', id: scope.chat.conversation.id })
    return { success: true }
  })
}

/** Marks a conversation read up to `messageId` (never backwards), and the notifications about it. */
export function readConversation(storage: Storage, userId: number, conversationId: number, messageId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const chat = conversationScope(sql, person, conversationId)
    if (isFailure(chat)) return chat
    const newest = sql.exec<{ id: number | null }>('SELECT max(id) AS id FROM rt_messages WHERE conversation_id = ?', conversationId).one().id ?? 0
    const upTo = Math.min(messageId, newest)
    if (upTo <= lastReadOf(sql, conversationId, person.id)) return { success: true }
    markRead(sql, conversationId, person.id, upTo)
    const read = sql.exec<{ id: number }>('SELECT id FROM rt_messages WHERE conversation_id = ? AND id <= ?', conversationId, upTo).toArray()
    readNotificationsOf(sql, person.id, read.map(row => ({ type: 'message' as const, id: row.id })))
    changed(sql, { t: 'conversation', id: conversationId })
    return { success: true }
  })
}

/** The system line under a message that became a card or an announcement. */
export function systemLine(sql: SqlStorage, person: Person, sourceMessageId: number, ref: { type: 'card' | 'post'; id: number; name: string }, at: number) {
  const source = sql.exec<{ conversation_id: number }>('SELECT conversation_id FROM rt_messages WHERE id = ?', sourceMessageId).one()
  const text = `${person.fullName} membuat ${ref.type === 'card' ? 'tugas' : 'pengumuman'} “${ref.name}” dari pesan ini`
  sql.exec(`INSERT INTO rt_messages (conversation_id, author_id, kind, body_text, reply_to_id, ref_type, ref_id, created_at)
    VALUES (?, ?, 'system', ?, ?, ?, ?, ?)`, source.conversation_id, person.id, text, sourceMessageId, ref.type, ref.id, at)
  sql.exec('UPDATE rt_conversations SET last_message_at = ? WHERE id = ?', at, source.conversation_id)
  changed(sql, { t: 'conversation', id: source.conversation_id })
}

/** The quote that starts a card or an announcement made from a message. */
export function quoteOf(sql: SqlStorage, messageId: number): { author: string; text: string; link: string } {
  const row = sql.exec<{ body_text: string; full_name: string | null; kind: 'room' | 'direct'; id: number; room_id: number | null }>(`SELECT m.body_text, a.full_name, c.kind, c.id, c.room_id
    FROM rt_messages m JOIN rt_conversations c ON c.id = m.conversation_id LEFT JOIN rt_members a ON a.user_id = m.author_id WHERE m.id = ?`, messageId).one()
  return { author: row.full_name ?? 'Mantan anggota', text: row.body_text, link: conversationLink(row) }
}

/** "Jadikan tugas": a card in a list I may add to, quoting the message; the chat gets a system line. */
export function messageToCard(storage: Storage, userId: number, messageId: number, input: MessageTaskInput): { id: number; roomId: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = messageScope(sql, person, messageId)
    if (isFailure(scope)) return scope
    if (scope.message.kind === 'system') return { error: 'Baris sistem tidak bisa dijadikan tugas.', status: 400 }
    if (scope.chat.readOnly) return { error: 'Percakapan ini hanya bisa dibaca.', status: 409 }
    const list = listRow(sql, input.listId)
    if (!list || list.archived_at !== null) return { error: 'List tidak ditemukan.', status: 404 }
    const room = writableRoom(sql, person, list.room_id)
    if (isFailure(room)) return room.status === 404 ? { error: 'List tidak ditemukan.', status: 404 } : room
    if (!can(room.role, 'item.create')) return forbidden
    const destination = `${messageId}:${list.id}`
    const replay = replayCreate(sql, person.id, 'message.card', destination, input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const result = cardScope(sql, person, replay.id)
      return isFailure(result) ? result : { id: replay.id, roomId: result.room.id }
    }
    const at = Date.now()
    const quote = quoteOf(sql, messageId)
    const description = richFromText(`Dari pesan ${quote.author}: “${quote.text}”`)
    const id = insertCard(sql, {
      roomId: room.id, boardId: list.board_id, listId: list.id, listType: list.complete_type, name: input.name, index: null, createdBy: person.id, dueAt: input.dueAt,
      description: description ? JSON.stringify(description) : null, descriptionText: `Dari pesan ${quote.author}: “${quote.text}”`,
    }, at)
    sql.exec('UPDATE rt_cards SET source_message_id = ? WHERE id = ?', messageId, id)
    const members = roomPeople(sql, room.id, input.memberIds)
    setCardMembers(sql, id, members, person.id, at)
    setCardLabels(sql, id, list.board_id, [])
    logActivity(sql, { roomId: room.id, actorId: person.id, action: 'card.create', targetType: 'card', targetId: id, summary: { name: input.name, list: list.name } }, at)
    notify(sql, { kind: 'assigned', userIds: members, actorId: person.id, targetType: 'card', targetId: id, roomId: room.id, link: cardLink(room.id, id), summary: { name: input.name } }, at)
    systemLine(sql, person, messageId, { type: 'card', id, name: input.name }, at)
    recordCreate(sql, person.id, 'message.card', destination, input.clientId, 'card', { id })
    return { id, roomId: room.id }
  })
}

