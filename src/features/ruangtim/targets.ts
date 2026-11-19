// Who sees and changes each kind of item (SPEC "Access"), so comments, cheers, attachments, and notifications work the
// same on cards, announcements, documents, chat messages, and files. Anything the person cannot see answers 404.
// Runs inside the Durable Object, in the same transaction as the write that depends on it.
import { can, canSeeItem, canSeeRoom } from './access'
import type { Failure, Feature } from './contract'
import type { Person } from './person'
import type { ItemRef, RoomWhat } from './realtime'
import { cardScope, isFailure, itemRoom, roomScope, type RoomScope } from './scope'

export type TargetType = 'card' | 'checklist_item' | 'post' | 'doc' | 'message' | 'comment' | 'file' | 'event' | 'checkin' | 'checkin_answer'

/** An item as `person` sees it. */
export type TargetScope = {
  type: TargetType
  id: number
  /** The room, or null for a direct chat's message (and its files). */
  room: RoomScope | null
  conversationId: number | null
  /** For live events: the item whose visibility narrows the room's. */
  item: ItemRef | undefined
  what: RoomWhat
  authorId: number | null
  /** The item's name, for notifications ("di *Revisi denah*"). */
  name: string
  /** Edit or archive the item, attach files to it. */
  canEdit: boolean
  /** Comment and cheer. */
  canReact: boolean
  /** The page that shows it. */
  link: string
  /** The thing a cheer or a comment sits in (the card of a comment), for notifications. */
  parent: ItemRef | null
}

const notFound = (what: string): Failure => ({ error: `${what} tidak ditemukan.`, status: 404 })
export const postNotFound = notFound('Pengumuman')
export const docNotFound = notFound('Dokumen')
export const messageNotFound = notFound('Pesan')
export const conversationNotFound = notFound('Percakapan')
export const folderNotFound = notFound('Folder')
export const fileNotFound = notFound('Berkas')
export const commentNotFound = notFound('Komentar')
export const eventNotFound = notFound('Jadwal')
export const checkinNotFound = notFound('Pertanyaan')
export const answerNotFound = notFound('Jawaban')

export const roomLink = (roomId: number, path = '') => `/app/ruang/${roomId}${path}`
export const cardLink = (roomId: number, cardId: number) => roomLink(roomId, `/tugas?kartu=${cardId}`)
export const postLink = (roomId: number, postId: number) => roomLink(roomId, `/pengumuman/${postId}`)
export const docLink = (roomId: number, docId: number) => roomLink(roomId, `/dokumen/d/${docId}`)
export const folderLink = (roomId: number, folderId: number | null) => roomLink(roomId, folderId ? `/dokumen/f/${folderId}` : '/dokumen')
/** An event's page, at one occurrence (`?at=` its start) when given. */
export const eventLink = (roomId: number, eventId: number, at: number | null = null) => roomLink(roomId, `/jadwal/${eventId}${at ? `?at=${at}` : ''}`)
export const checkinLink = (roomId: number, checkinId: number) => roomLink(roomId, `/pertanyaan/${checkinId}`)
export const conversationLink = (conversation: { kind: 'room' | 'direct'; id: number; room_id: number | null }) =>
  conversation.kind === 'room' ? roomLink(conversation.room_id!, '/chat') : `/app/pesan/${conversation.id}`

const hasFeature = (sql: SqlStorage, roomId: number, feature: Feature) =>
  (JSON.parse(sql.exec<{ features: string }>('SELECT features FROM rt_rooms WHERE id = ?', roomId).one().features) as Feature[]).includes(feature)

// ---- Announcements ----

export type PostRow = {
  id: number; room_id: number; title: string; secret: number; created_by: number | null; closes_at: number | null; closed_at: number | null; archived_at: number | null
}

export function postScope(sql: SqlStorage, person: Person, postId: number): (TargetScope & { post: PostRow; recipient: boolean }) | Failure {
  const post = sql.exec<PostRow>('SELECT id, room_id, title, secret, created_by, closes_at, closed_at, archived_at FROM rt_posts WHERE id = ?', postId).toArray()[0]
  if (!post) return postNotFound
  const visible = roomScope(sql, person, post.room_id)
  if (isFailure(visible)) return postNotFound
  const room = itemRoom(sql, person, visible, 'post', postId)
  const own = post.created_by === person.id
  const recipient = sql.exec('SELECT 1 FROM rt_post_recipients WHERE post_id = ? AND user_id = ?', postId, person.id).toArray().length > 0
  if (!canSeeItem(person.role, true, { secret: post.secret === 1, member: recipient || own })) return postNotFound
  return {
    type: 'post', id: postId, room, conversationId: null, item: { type: 'post', id: postId }, what: 'posts', authorId: post.created_by, name: post.title,
    canEdit: !room.archived && can(room.role, 'item.edit', { own }), canReact: !room.archived && can(room.role, 'comment'),
    link: postLink(room.id, postId), parent: null, post, recipient,
  }
}

// ---- Documents and folders ----

export type DocRow = { id: number; room_id: number; folder_id: number | null; title: string; secret: number; created_by: number | null; archived_at: number | null }

export function docScope(sql: SqlStorage, person: Person, docId: number): (TargetScope & { doc: DocRow }) | Failure {
  const doc = sql.exec<DocRow>('SELECT id, room_id, folder_id, title, secret, created_by, archived_at FROM rt_docs WHERE id = ?', docId).toArray()[0]
  if (!doc) return docNotFound
  const visible = roomScope(sql, person, doc.room_id)
  if (isFailure(visible)) return docNotFound
  const room = itemRoom(sql, person, visible, 'doc', docId)
  const own = doc.created_by === person.id
  if (!canSeeItem(person.role, true, { secret: doc.secret === 1, member: own })) return docNotFound
  return {
    type: 'doc', id: docId, room, conversationId: null, item: { type: 'doc', id: docId }, what: 'docs', authorId: doc.created_by, name: doc.title,
    canEdit: !room.archived && can(room.role, 'item.edit', { own }), canReact: !room.archived && can(room.role, 'comment'),
    link: docLink(room.id, docId), parent: null, doc,
  }
}

export type FolderRow = { id: number; room_id: number; parent_id: number | null; name: string; created_by: number | null; archived_at: number | null }

export function folderScope(sql: SqlStorage, person: Person, folderId: number): { folder: FolderRow; room: RoomScope; canEdit: boolean } | Failure {
  const folder = sql.exec<FolderRow>('SELECT id, room_id, parent_id, name, created_by, archived_at FROM rt_folders WHERE id = ?', folderId).toArray()[0]
  if (!folder) return folderNotFound
  const room = roomScope(sql, person, folder.room_id)
  if (isFailure(room)) return folderNotFound
  return { folder, room, canEdit: !room.archived && can(room.role, 'item.edit', { own: folder.created_by === person.id }) }
}

// ---- Events and check-ins ----

export type EventRow = {
  id: number; room_id: number; title: string; starts_at: number; ends_at: number; all_day: number; repeat: string; reminder_minutes: number | null
  secret: number; created_by: number | null; archived_at: number | null
}
export const EVENT_COLUMNS = 'id, room_id, title, starts_at, ends_at, all_day, repeat, reminder_minutes, secret, created_by, archived_at'

export function eventScope(sql: SqlStorage, person: Person, eventId: number): (TargetScope & { event: EventRow; participant: boolean }) | Failure {
  const event = sql.exec<EventRow>(`SELECT ${EVENT_COLUMNS} FROM rt_events WHERE id = ?`, eventId).toArray()[0]
  if (!event) return eventNotFound
  const visible = roomScope(sql, person, event.room_id)
  if (isFailure(visible)) return eventNotFound
  const room = itemRoom(sql, person, visible, 'event', eventId)
  const own = event.created_by === person.id
  const participant = sql.exec('SELECT 1 FROM rt_event_participants WHERE event_id = ? AND user_id = ?', eventId, person.id).toArray().length > 0
  if (!canSeeItem(person.role, true, { secret: event.secret === 1, member: participant || own })) return eventNotFound
  return {
    type: 'event', id: eventId, room, conversationId: null, item: { type: 'event', id: eventId }, what: 'events', authorId: event.created_by, name: event.title,
    canEdit: !room.archived && can(room.role, 'item.edit', { own }), canReact: !room.archived && can(room.role, 'comment'),
    link: eventLink(room.id, eventId), parent: null, event, participant,
  }
}

export type CheckinRow = {
  id: number; room_id: number; question: string; days: string; time: string; secret: number; paused: number; next_round_at: number | null
  created_by: number | null; archived_at: number | null
}
export const CHECKIN_COLUMNS = 'id, room_id, question, days, time, secret, paused, next_round_at, created_by, archived_at'

export function checkinScope(sql: SqlStorage, person: Person, checkinId: number): (TargetScope & { checkin: CheckinRow; recipient: boolean }) | Failure {
  const checkin = sql.exec<CheckinRow>(`SELECT ${CHECKIN_COLUMNS} FROM rt_checkins WHERE id = ?`, checkinId).toArray()[0]
  if (!checkin) return checkinNotFound
  const visible = roomScope(sql, person, checkin.room_id)
  if (isFailure(visible)) return checkinNotFound
  const room = itemRoom(sql, person, visible, 'checkin', checkinId)
  const own = checkin.created_by === person.id
  const recipient = sql.exec('SELECT 1 FROM rt_checkin_recipients WHERE checkin_id = ? AND user_id = ?', checkinId, person.id).toArray().length > 0
  if (!canSeeItem(person.role, true, { secret: checkin.secret === 1, member: recipient || own })) return checkinNotFound
  return {
    type: 'checkin', id: checkinId, room, conversationId: null, item: { type: 'checkin', id: checkinId }, what: 'checkins', authorId: checkin.created_by,
    name: checkin.question, canEdit: !room.archived && can(room.role, 'item.edit', { own }), canReact: !room.archived && can(room.role, 'comment'),
    link: checkinLink(room.id, checkinId), parent: null, checkin, recipient,
  }
}

/** An answer to a check-in round: seen by whoever sees the check-in; only its author edits it. */
export function answerScope(sql: SqlStorage, person: Person, answerId: number): (TargetScope & { answer: { id: number; round_id: number; checkin_id: number; user_id: number | null } }) | Failure {
  const answer = sql.exec<{ id: number; round_id: number; checkin_id: number; user_id: number | null }>('SELECT id, round_id, checkin_id, user_id FROM rt_checkin_answers WHERE id = ?', answerId).toArray()[0]
  if (!answer) return answerNotFound
  const checkin = checkinScope(sql, person, answer.checkin_id)
  if (isFailure(checkin)) return answerNotFound
  return {
    ...checkin, type: 'checkin_answer', id: answerId, authorId: answer.user_id,
    canEdit: checkin.canReact && answer.user_id === person.id, link: `${checkin.link}#jawaban-${answerId}`, parent: { type: 'checkin', id: answer.checkin_id }, answer,
  }
}

// ---- Chats ----

export type ConversationRow = { id: number; kind: 'room' | 'direct'; room_id: number | null; user_a: number | null; user_b: number | null }

export type ConversationScope = {
  conversation: ConversationRow
  room: RoomScope | null
  /** Room chat off, room archived, or the other person gone. */
  readOnly: boolean
  /** The people who read it: the room's (as they see it) or the two of a direct chat. */
  title: string
  other: { id: number; fullName: string; active: boolean } | null
}

/** A conversation: a room's chat (anyone who sees the room) or a direct chat (only its two people, never Pengelolaan). */
export function conversationScope(sql: SqlStorage, person: Person, conversationId: number): ConversationScope | Failure {
  const conversation = sql.exec<ConversationRow>('SELECT id, kind, room_id, user_a, user_b FROM rt_conversations WHERE id = ?', conversationId).toArray()[0]
  if (!conversation) return conversationNotFound
  if (conversation.kind === 'room') {
    const room = roomScope(sql, person, conversation.room_id!)
    if (isFailure(room)) return conversationNotFound
    return { conversation, room, readOnly: room.archived || !hasFeature(sql, room.id, 'chat'), title: room.name, other: null }
  }
  if (conversation.user_a !== person.id && conversation.user_b !== person.id) return conversationNotFound
  const otherId = conversation.user_a === person.id ? conversation.user_b : conversation.user_a
  const other = otherId === null ? null : sql.exec<{ full_name: string; active: number }>(`SELECT m.full_name, users.active FROM rt_members m
    JOIN users ON users.id = m.user_id WHERE m.user_id = ?`, otherId).toArray()[0]
  return {
    conversation, room: null, readOnly: !other || other.active !== 1, title: other?.full_name ?? 'Mantan anggota',
    other: other && otherId !== null ? { id: otherId, fullName: other.full_name, active: other.active === 1 } : null,
  }
}

export type MessageRow = { id: number; conversation_id: number; author_id: number | null; kind: string; body_text: string; deleted_at: number | null; file_id: number | null }

export function messageScope(sql: SqlStorage, person: Person, messageId: number): (TargetScope & { message: MessageRow; chat: ConversationScope }) | Failure {
  const message = sql.exec<MessageRow>('SELECT id, conversation_id, author_id, kind, body_text, deleted_at, file_id FROM rt_messages WHERE id = ?', messageId).toArray()[0]
  if (!message || message.deleted_at !== null) return messageNotFound
  const chat = conversationScope(sql, person, message.conversation_id)
  if (isFailure(chat)) return messageNotFound
  return {
    type: 'message', id: messageId, room: chat.room, conversationId: chat.conversation.id, item: undefined, what: 'chat', authorId: message.author_id,
    name: message.body_text.slice(0, 80) || 'pesan', canEdit: !chat.readOnly && message.author_id === person.id, canReact: !chat.readOnly,
    link: conversationLink(chat.conversation), parent: null, message, chat,
  }
}

// ---- Any target ----

/** The card, announcement, document, message, checklist item, comment, or file as `person` sees it. */
export function targetScope(sql: SqlStorage, person: Person, type: TargetType, id: number): TargetScope | Failure {
  switch (type) {
    case 'card': {
      const scope = cardScope(sql, person, id)
      if (isFailure(scope)) return scope
      return {
        type, id, room: scope.room, conversationId: null, item: { type: 'card', id }, what: 'cards', authorId: scope.card.created_by, name: scope.card.name,
        canEdit: scope.canEdit && !scope.room.archived, canReact: !scope.room.archived && can(scope.room.role, 'comment'),
        link: cardLink(scope.room.id, id), parent: null,
      }
    }
    case 'checklist_item': {
      const item = sql.exec<{ card_id: number; name: string }>('SELECT card_id, name FROM rt_checklist_items WHERE id = ?', id).toArray()[0]
      if (!item) return notFound('Item ceklis')
      const card = targetScope(sql, person, 'card', item.card_id)
      if (isFailure(card)) return notFound('Item ceklis')
      const member = sql.exec('SELECT 1 FROM rt_checklist_item_members WHERE item_id = ? AND user_id = ?', id, person.id).toArray().length > 0
      return { ...card, type, id, name: item.name, canEdit: card.canEdit || (member && !card.room!.archived), parent: { type: 'card', id: item.card_id } }
    }
    case 'post': return postScope(sql, person, id)
    case 'doc': return docScope(sql, person, id)
    case 'event': return eventScope(sql, person, id)
    case 'checkin': return checkinScope(sql, person, id)
    case 'checkin_answer': return answerScope(sql, person, id)
    case 'message': return messageScope(sql, person, id)
    case 'comment': {
      const comment = sql.exec<{ target_type: 'card' | 'post' | 'doc' | 'event' | 'checkin_answer'; target_id: number; occurrence_at: number | null; created_by: number | null; content_text: string }>(
        'SELECT target_type, target_id, occurrence_at, created_by, content_text FROM rt_comments WHERE id = ? AND deleted_at IS NULL', id).toArray()[0]
      if (!comment) return commentNotFound
      const parent = targetScope(sql, person, comment.target_type, comment.target_id)
      if (isFailure(parent)) return commentNotFound
      return {
        ...parent, type, id, authorId: comment.created_by,
        canEdit: comment.created_by === person.id && parent.canReact,
        // A comment on an answer sits in its check-in; one on an event, in that occurrence.
        parent: comment.target_type === 'checkin_answer' ? parent.parent : { type: comment.target_type, id: comment.target_id },
        link: comment.target_type === 'event' && parent.room ? eventLink(parent.room.id, comment.target_id, comment.occurrence_at) : parent.link,
      }
    }
    case 'file': return fileTargetScope(sql, person, id)
  }
}

export type FileRowLite = { id: number; room_id: number | null; target_type: string | null; target_id: number | null; folder_id: number | null; created_by: number | null; name: string }

/** A file: through what it is attached to, or (in Dokumen & File) through its room. */
function fileTargetScope(sql: SqlStorage, person: Person, fileId: number): TargetScope | Failure {
  const file = sql.exec<FileRowLite>('SELECT id, room_id, target_type, target_id, folder_id, created_by, name FROM rt_files WHERE id = ? AND deleted_at IS NULL', fileId).toArray()[0]
  if (!file) return fileNotFound
  const own = file.created_by === person.id
  if (file.target_type === null) {
    if (file.room_id === null) return fileNotFound
    const room = roomScope(sql, person, file.room_id)
    if (isFailure(room)) return fileNotFound
    return {
      type: 'file', id: fileId, room, conversationId: null, item: undefined, what: 'docs', authorId: file.created_by, name: file.name,
      canEdit: !room.archived && can(room.role, 'item.edit', { own }), canReact: !room.archived && can(room.role, 'comment'),
      link: folderLink(room.id, file.folder_id), parent: null,
    }
  }
  const parent = targetScope(sql, person, file.target_type as TargetType, file.target_id!)
  if (isFailure(parent)) return fileNotFound
  const writable = parent.room ? !parent.room.archived : parent.canReact
  return {
    ...parent, type: 'file', id: fileId, authorId: file.created_by, name: file.name,
    canEdit: writable && (own ? parent.canReact : !!parent.room && can(parent.room.role, 'item.edit')),
    parent: parent.type === 'card' || parent.type === 'post' || parent.type === 'doc' || parent.type === 'event' || parent.type === 'checkin' ? { type: parent.type, id: parent.id } : parent.parent,
  }
}

/** Whether `userId` (any person) can see the target now: for notifications, read back for the person they are for. */
export function personSees(sql: SqlStorage, person: Person, type: TargetType, id: number): boolean {
  return !isFailure(targetScope(sql, person, type, id))
}

/** People of the company who see a room (members, plus Pengelolaan). */
export function roomAudience(sql: SqlStorage, roomId: number): number[] {
  return sql.exec<{ id: number; role: string; member: number }>(`SELECT m.user_id AS id, m.role,
      EXISTS (SELECT 1 FROM rt_room_members rm WHERE rm.room_id = ? AND rm.user_id = m.user_id) AS member
    FROM rt_members m JOIN users ON users.id = m.user_id WHERE users.active = 1`, roomId).toArray()
    .filter(row => canSeeRoom(row.role as Person['role'], row.member === 1)).map(row => row.id)
}

/** Members of a room only (not Pengelolaan who merely see it): the default recipients of an announcement. */
export function roomMembers(sql: SqlStorage, roomId: number): number[] {
  return sql.exec<{ id: number }>(`SELECT rm.user_id AS id FROM rt_room_members rm JOIN users ON users.id = rm.user_id
    WHERE rm.room_id = ? AND users.active = 1`, roomId).toArray().map(row => row.id)
}

