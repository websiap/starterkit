// Announcements (SPEC "Pengumuman"): a title, a rich body with files, recipients (the room's members by default), a
// closing date (never, after N days, or a date; past it the post counts as finished), comments, cheers, and who has
// read it. Also used as a discussion thread. Runs inside the Durable Object.
import { can } from './access'
import { recordCreate, replayCreate } from './task-creates'
import { logActivity } from './activity'
import { cheersFor } from './cheers'
import { systemLine } from './chat'
import type { Failure, Ok } from './contract'
import type { PostClose, PostChange, PostDetail, PostInput, PostSummary } from './contract-comm'
import { filesFor } from './files'
import { setJob } from './jobs'
import { notify, readNotificationsOf } from './notifications'
import type { Person } from './person'
import { changed } from './realtime'
import type { RichDoc } from './richtext'
import { asPerson, forbidden, isFailure, roomPeople, roomScope, writableRoom, type Storage } from './scope'
import { messageScope, postLink, postScope, roomMembers, type PostRow } from './targets'

const DAY = 86_400_000

const closesAt = (close: PostClose, at: number) => close.kind === 'never' ? null : close.kind === 'days' ? at + close.days * DAY : close.at

const isClosed = (post: { closed_at: number | null; closes_at: number | null }, now: number) =>
  post.closed_at !== null || (post.closes_at !== null && post.closes_at <= now)

type SummaryRow = PostRow & { created_at: number; author: string | null; recipients: number; comments: number; my_read: number | null; recipient: number }

const SUMMARY_SELECT = `SELECT p.id, p.room_id, p.title, p.secret, p.created_by, p.closes_at, p.closed_at, p.archived_at, p.created_at, m.full_name AS author,
    (SELECT count(*) FROM rt_post_recipients WHERE post_id = p.id) AS recipients,
    (SELECT count(*) FROM rt_comments WHERE target_type = 'post' AND target_id = p.id AND deleted_at IS NULL) AS comments,
    (SELECT read_at FROM rt_post_recipients WHERE post_id = p.id AND user_id = ?1) AS my_read,
    EXISTS (SELECT 1 FROM rt_post_recipients WHERE post_id = p.id AND user_id = ?1) AS recipient
  FROM rt_posts p LEFT JOIN rt_members m ON m.user_id = p.created_by`

/** SQL condition: post `p` is visible to `person` given they see its room (secret posts: recipients, author, Pengelolaan). */
export const visiblePostSql = (person: Person) => can(person.role, 'secret.seeAll')
  ? '1 = 1'
  : '(p.secret = 0 OR p.created_by = ?1 OR EXISTS (SELECT 1 FROM rt_post_recipients vr WHERE vr.post_id = p.id AND vr.user_id = ?1))'

const summaryOf = (row: SummaryRow, now: number): PostSummary => ({
  id: row.id, roomId: row.room_id, title: row.title, createdAt: row.created_at,
  author: row.created_by === null ? null : { id: row.created_by, fullName: row.author ?? 'Mantan anggota' },
  recipients: row.recipients, comments: row.comments, secret: row.secret === 1, closed: isClosed(row, now), closesAt: row.closes_at,
  archived: row.archived_at !== null, unread: row.recipient === 1 && row.my_read === null,
})

/** Sets a post's `post_close` job: the scheduler records the closing when its time comes. */
export function schedulePostClose(sql: SqlStorage, postId: number) {
  const post = sql.exec<{ closes_at: number | null; closed_at: number | null }>('SELECT closes_at, closed_at FROM rt_posts WHERE id = ?', postId).toArray()[0]
  setJob(sql, 'post_close', postId, post && post.closes_at !== null && post.closed_at === null ? post.closes_at : null)
}

/** A room's announcements, newest first; `archived` lists the archived ones instead. */
export function listPosts(storage: Storage, userId: number, roomId: number, archived: boolean): PostSummary[] | Failure {
  return asPerson(storage, userId, person => {
    const room = roomScope(storage.sql, person, roomId)
    if (isFailure(room)) return room
    return postsOf(storage.sql, person, roomId, archived)
  })
}

/** The posts of a room `person` sees (call after checking the room). */
export function postsOf(sql: SqlStorage, person: Person, roomId: number, archived: boolean, limit = 200): PostSummary[] {
  const now = Date.now()
  return sql.exec<SummaryRow>(`${SUMMARY_SELECT} WHERE p.room_id = ?2 AND p.archived_at IS ${archived ? 'NOT ' : ''}NULL AND ${visiblePostSql(person)}
    ORDER BY p.id DESC LIMIT ?3`, person.id, roomId, limit).toArray().map(row => summaryOf(row, now))
}

export function postDetail(storage: Storage, userId: number, postId: number): PostDetail | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = postScope(sql, person, postId)
    if (isFailure(scope)) return scope
    const row = sql.exec<SummaryRow & { body: string | null; source_message_id: number | null }>(`${SUMMARY_SELECT.replace('SELECT p.id,', 'SELECT p.body, p.source_message_id, p.id,')} WHERE p.id = ?2`, person.id, postId).one()
    const readers = sql.exec<{ id: number; full_name: string; read_at: number | null }>(`SELECT r.user_id AS id, m.full_name, r.read_at FROM rt_post_recipients r
      JOIN rt_members m ON m.user_id = r.user_id WHERE r.post_id = ? ORDER BY r.read_at IS NULL, r.read_at, m.full_name COLLATE NOCASE`, postId).toArray()
    return {
      ...summaryOf(row, Date.now()),
      body: row.body ? JSON.parse(row.body) as RichDoc : null,
      files: filesFor(sql, 'post', [postId], person.id).get(postId) ?? [],
      cheers: cheersFor(sql, 'post', [postId], person.id).get(postId) ?? [],
      readers: readers.map(reader => ({ id: reader.id, fullName: reader.full_name, readAt: reader.read_at })),
      recipientIds: readers.map(reader => reader.id),
      sourceMessageId: row.source_message_id,
      allowed: { edit: scope.canEdit, comment: scope.canReact },
    }
  })
}

/** Records that I opened it ("Diterima oleh"), and answers my notification about it. */
export function readPost(storage: Storage, userId: number, postId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = postScope(sql, person, postId)
    if (isFailure(scope)) return scope
    const at = Date.now()
    const changedRead = sql.exec('UPDATE rt_post_recipients SET read_at = ? WHERE post_id = ? AND user_id = ? AND read_at IS NULL RETURNING post_id', at, postId, person.id).toArray().length
    sql.exec("INSERT OR IGNORE INTO rt_seen (target_type, target_id, user_id, seen_at) VALUES ('post', ?, ?, ?)", postId, person.id, at)
    readNotificationsOf(sql, person.id, [{ type: 'post', id: postId }])
    if (changedRead) logRead(sql, scope.room!.id, postId)
    return { success: true }
  })
}

// The author's "Diterima oleh" list refreshes; nothing goes to the activity feed.
const logRead = (sql: SqlStorage, roomId: number, postId: number) => changed(sql, { t: 'room', roomId, what: 'posts', item: { type: 'post', id: postId } })

/** Recipients among `ids` who belong to the room (or everyone in it), never the author. */
function recipientsOf(sql: SqlStorage, roomId: number, ids: number[] | null, authorId: number): number[] {
  return (ids === null ? roomMembers(sql, roomId) : roomPeople(sql, roomId, ids)).filter(id => id !== authorId)
}

export function createPost(storage: Storage, userId: number, input: PostInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const room = writableRoom(sql, person, input.roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'item.create')) return forbidden
    if (input.sourceMessageId !== null) {
      const source = messageScope(sql, person, input.sourceMessageId)
      if (isFailure(source)) return source
      if (source.message.kind === 'system') return { error: 'Baris sistem tidak bisa dijadikan pengumuman.', status: 400 }
    }
    const destination = `${room.id}:${input.sourceMessageId ?? 0}`
    const replay = replayCreate(sql, person.id, 'post.create', destination, input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const scope = postScope(sql, person, replay.id)
      return isFailure(scope) ? scope : { id: replay.id }
    }
    const recipients = recipientsOf(sql, room.id, input.recipientIds, person.id)
    if (input.recipientIds !== null && !recipients.length) return { error: 'Pilih paling sedikit satu penerima di ruang ini.', status: 400 }
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_posts (room_id, title, body, body_text, closes_at, secret, source_message_id, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, room.id, input.title, input.body.doc ? JSON.stringify(input.body.doc) : null, input.body.text,
    closesAt(input.close, at), input.secret ? 1 : 0, input.sourceMessageId, person.id, at, at).one().id
    recordCreate(sql, person.id, 'post.create', destination, input.clientId, 'post', { id })
    for (const user of recipients) sql.exec('INSERT INTO rt_post_recipients (post_id, user_id) VALUES (?, ?)', id, user)
    schedulePostClose(sql, id)
    saveMentions(sql, id, room.id, input.body.mentions)
    logActivity(sql, { roomId: room.id, actorId: person.id, action: 'post.create', targetType: 'post', targetId: id, summary: { name: input.title } }, at)
    notify(sql, { kind: 'post', userIds: recipients, actorId: person.id, targetType: 'post', targetId: id, roomId: room.id, link: postLink(room.id, id), summary: { name: input.title } }, at)
    const mentioned = input.body.mentions.filter(user => !recipients.includes(user))
    notify(sql, { kind: 'mention', userIds: mentioned, actorId: person.id, targetType: 'post', targetId: id, roomId: room.id, link: postLink(room.id, id), summary: { name: input.title } }, at)
    if (input.sourceMessageId !== null) systemLine(sql, person, input.sourceMessageId, { type: 'post', id, name: input.title }, at)
    return { id }
  })
}

function saveMentions(sql: SqlStorage, postId: number, roomId: number, ids: number[]) {
  sql.exec("DELETE FROM rt_mentions WHERE source_type = 'post' AND source_id = ?", postId)
  for (const user of roomPeople(sql, roomId, ids)) sql.exec("INSERT OR IGNORE INTO rt_mentions (source_type, source_id, user_id) VALUES ('post', ?, ?)", postId, user)
}

/** Edits, closes or reopens, makes secret or public, changes recipients, archives or restores an announcement. */
export function changePost(storage: Storage, userId: number, postId: number, change: PostChange): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = postScope(sql, person, postId)
    if (isFailure(scope)) return scope
    const room = scope.room!
    if (room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!scope.canEdit) return forbidden
    const { post } = scope
    // Checks first: a returned error does not roll back.
    const recipients = change.recipientIds ? recipientsOf(sql, room.id, change.recipientIds, post.created_by ?? person.id) : null
    if (recipients && !recipients.length) return { error: 'Pilih paling sedikit satu penerima di ruang ini.', status: 400 }
    const secret = change.secret ?? post.secret === 1
    const stillSees = can(person.role, 'secret.seeAll') || post.created_by === person.id || (recipients ? recipients.includes(person.id) : scope.recipient)
    if (secret && !stillSees) return { error: 'Pengumuman rahasia: kamu akan kehilangan akses jika keluar dari penerimanya.', status: 409 }

    const at = Date.now()
    const log = (action: string) => logActivity(sql, { roomId: room.id, actorId: person.id, action, targetType: 'post', targetId: postId, summary: { name: change.title ?? post.title } }, at)
    if (change.title !== undefined) sql.exec('UPDATE rt_posts SET title = ? WHERE id = ?', change.title, postId)
    if (change.body !== undefined) {
      sql.exec('UPDATE rt_posts SET body = ?, body_text = ? WHERE id = ?', change.body.doc ? JSON.stringify(change.body.doc) : null, change.body.text, postId)
      saveMentions(sql, postId, room.id, change.body.mentions)
    }
    if (change.title !== undefined || change.body !== undefined) log('post.update')
    if (change.close !== undefined) sql.exec('UPDATE rt_posts SET closes_at = ?, closed_at = NULL WHERE id = ?', closesAt(change.close, at), postId)
    if (change.closed !== undefined) {
      sql.exec('UPDATE rt_posts SET closed_at = ? WHERE id = ?', change.closed ? at : null, postId)
      if (!change.closed && post.closes_at !== null && post.closes_at <= at) sql.exec('UPDATE rt_posts SET closes_at = NULL WHERE id = ?', postId)
      log(change.closed ? 'post.close' : 'post.reopen')
    }
    if (recipients) {
      const before = new Set(sql.exec<{ user_id: number }>('SELECT user_id FROM rt_post_recipients WHERE post_id = ?', postId).toArray().map(row => row.user_id))
      sql.exec(`DELETE FROM rt_post_recipients WHERE post_id = ? AND user_id NOT IN (${recipients.map(() => '?').join(', ')})`, postId, ...recipients)
      for (const user of recipients) sql.exec('INSERT OR IGNORE INTO rt_post_recipients (post_id, user_id) VALUES (?, ?)', postId, user)
      notify(sql, { kind: 'post', userIds: recipients.filter(user => !before.has(user)), actorId: person.id, targetType: 'post', targetId: postId, roomId: room.id,
        link: postLink(room.id, postId), summary: { name: change.title ?? post.title } }, at)
      log('post.recipients')
    }
    if (change.secret !== undefined && change.secret !== (post.secret === 1)) {
      sql.exec('UPDATE rt_posts SET secret = ? WHERE id = ?', change.secret ? 1 : 0, postId)
      log(change.secret ? 'post.secret' : 'post.public')
    }
    if (change.archived !== undefined && change.archived !== (post.archived_at !== null)) {
      sql.exec('UPDATE rt_posts SET archived_at = ? WHERE id = ?', change.archived ? at : null, postId)
      log(change.archived ? 'post.archive' : 'post.restore')
    }
    sql.exec('UPDATE rt_posts SET updated_at = ? WHERE id = ?', at, postId)
    if (change.close !== undefined || change.closed !== undefined) schedulePostClose(sql, postId)
    changed(sql, { t: 'room', roomId: room.id, what: 'posts', item: { type: 'post', id: postId } })
    return { success: true }
  })
}
