// Comments on cards, announcements, and documents, with one level of replies (Cicle's "discussions"), mentions, and
// cheers. Only the author edits; the author or a room leader deletes, which removes the replies, their cheers, and
// mentions. The item's author and members, the parent comment's author, and the people mentioned are told. Runs inside
// the Durable Object.
import { can } from './access'
import { logActivity } from './activity'
import { cheersFor, deleteCheers } from './cheers'
import type { Failure, Ok } from './contract'
import type { Comment, CommentInput } from './contract-tasks'
import { notify, readNotificationsOf } from './notifications'
import type { Person } from './person'
import { changed } from './realtime'
import type { RichDoc, RichText } from './richtext'
import { asPerson, forbidden, isFailure, roomPeople, type Storage } from './scope'
import { commentNotFound, targetScope, type TargetScope } from './targets'

export type CommentTarget = 'card' | 'post' | 'doc'
export const COMMENT_TARGETS: readonly CommentTarget[] = ['card', 'post', 'doc']

type CommentRow = { id: number; parent_id: number | null; content: string; created_by: number | null; full_name: string | null; created_at: number; updated_at: number }

/** The item a comment is on, as `person` sees it (room scope required: comments live in rooms). */
function itemScope(sql: SqlStorage, person: Person, type: CommentTarget, id: number) {
  const scope = targetScope(sql, person, type, id)
  if (isFailure(scope)) return scope
  return scope.room ? scope as TargetScope & { room: NonNullable<TargetScope['room']> } : commentNotFound
}

export function listComments(storage: Storage, userId: number, type: CommentTarget, targetId: number): Comment[] | Failure {
  return asPerson(storage, userId, person => {
    const scope = itemScope(storage.sql, person, type, targetId)
    if (isFailure(scope)) return scope
    const rows = storage.sql.exec<CommentRow>(`SELECT c.id, c.parent_id, c.content, c.created_by, m.full_name, c.created_at, c.updated_at
      FROM rt_comments c LEFT JOIN rt_members m ON m.user_id = c.created_by
      WHERE c.target_type = ? AND c.target_id = ? AND c.deleted_at IS NULL ORDER BY c.id`, type, targetId).toArray()
    const cheers = cheersFor(storage.sql, 'comment', rows.map(row => row.id), person.id)
    const leader = can(scope.room.role, 'item.edit')
    const toComment = (row: CommentRow): Comment => ({
      id: row.id, parentId: row.parent_id, content: JSON.parse(row.content) as RichDoc, createdAt: row.created_at, updatedAt: row.updated_at,
      author: row.created_by === null ? null : { id: row.created_by, fullName: row.full_name ?? 'Mantan anggota' },
      cheers: cheers.get(row.id) ?? [], replies: [], mine: row.created_by === person.id,
      canDelete: !scope.room.archived && (row.created_by === person.id || leader),
    })
    const top = rows.filter(row => row.parent_id === null).map(toComment)
    const byId = new Map(top.map(comment => [comment.id, comment]))
    for (const row of rows) if (row.parent_id !== null) byId.get(row.parent_id)?.replies.push(toComment(row))
    return top
  })
}

/** People who see the item: a secret one narrows the room to its members (and Pengelolaan). */
function visiblePeople(sql: SqlStorage, scope: TargetScope & { room: NonNullable<TargetScope['room']> }, ids: number[]): number[] {
  const people = roomPeople(sql, scope.room.id, ids)
  return people.filter(id => {
    const person = sql.exec<{ role: Person['role']; full_name: string }>('SELECT role, full_name FROM rt_members WHERE user_id = ?', id).toArray()[0]
    return person && !isFailure(targetScope(sql, { id, role: person.role, fullName: person.full_name }, scope.type, scope.id))
  })
}

function saveMentions(sql: SqlStorage, scope: TargetScope & { room: NonNullable<TargetScope['room']> }, commentId: number, content: RichText): number[] {
  const before = new Set(sql.exec<{ user_id: number }>("SELECT user_id FROM rt_mentions WHERE source_type = 'comment' AND source_id = ?", commentId).toArray().map(row => row.user_id))
  sql.exec("DELETE FROM rt_mentions WHERE source_type = 'comment' AND source_id = ?", commentId)
  const people = visiblePeople(sql, scope, content.mentions)
  for (const id of people) sql.exec("INSERT OR IGNORE INTO rt_mentions (source_type, source_id, user_id) VALUES ('comment', ?, ?)", commentId, id)
  return people.filter(id => !before.has(id))
}

/** Who follows an item's comments: its author and, for a card, its members. */
function followers(sql: SqlStorage, scope: TargetScope): number[] {
  const people = scope.authorId === null ? [] : [scope.authorId]
  if (scope.type === 'card') people.push(...sql.exec<{ user_id: number }>('SELECT user_id FROM rt_card_members WHERE card_id = ?', scope.id).toArray().map(row => row.user_id))
  return people
}

const ITEM_ACTIVITY = { card: 'card', post: 'post', doc: 'doc' } as const

export function createComment(storage: Storage, userId: number, type: CommentTarget, targetId: number, input: CommentInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = itemScope(sql, person, type, targetId)
    if (isFailure(scope)) return scope
    if (scope.room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!scope.canReact) return forbidden
    let parentId = input.parentId
    let parentAuthor: number | null = null
    if (parentId !== null) {
      const parent = sql.exec<{ parent_id: number | null; created_by: number | null }>('SELECT parent_id, created_by FROM rt_comments WHERE id = ? AND target_type = ? AND target_id = ? AND deleted_at IS NULL',
        parentId, type, targetId).toArray()[0]
      if (!parent) return commentNotFound
      // Replies have no replies: answering a reply answers its comment.
      parentId = parent.parent_id ?? parentId
      parentAuthor = parent.created_by
    }
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_comments (room_id, target_type, target_id, parent_id, content, content_text, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, scope.room.id, type, targetId, parentId, JSON.stringify(input.content.doc), input.content.text, person.id, at, at).one().id
    const mentioned = saveMentions(sql, scope, id, input.content)
    logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: parentId ? 'comment.reply' : 'comment.create', targetType: ITEM_ACTIVITY[type], targetId,
      summary: { name: scope.name, text: input.content.text.slice(0, 140) } }, at)
    const summary = { name: scope.name, text: input.content.text.slice(0, 140) }
    const base = { actorId: person.id, targetType: 'comment' as const, targetId: id, roomId: scope.room.id, link: scope.link, summary }
    notify(sql, { ...base, kind: 'mention', userIds: mentioned }, at)
    const told = new Set(mentioned)
    if (parentAuthor !== null && !told.has(parentAuthor)) {
      notify(sql, { ...base, kind: 'reply', userIds: [parentAuthor] }, at)
      told.add(parentAuthor)
    }
    notify(sql, { ...base, kind: 'comment', userIds: followers(sql, scope).filter(user => !told.has(user)) }, at)
    // Answering is reading: my notifications about this item's comments are done.
    readNotificationsOf(sql, person.id, commentIdsOf(sql, type, targetId).map(comment => ({ type: 'comment' as const, id: comment })))
    return { id }
  })
}

const commentIdsOf = (sql: SqlStorage, type: CommentTarget, targetId: number) =>
  sql.exec<{ id: number }>('SELECT id FROM rt_comments WHERE target_type = ? AND target_id = ?', type, targetId).toArray().map(row => row.id)

/** Edits my comment (content) or deletes it (null): replies, cheers, mentions, attachments, and notifications go too. */
export function changeComment(storage: Storage, userId: number, commentId: number, content: RichText | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const comment = sql.exec<{ target_type: CommentTarget; target_id: number; created_by: number | null }>('SELECT target_type, target_id, created_by FROM rt_comments WHERE id = ? AND deleted_at IS NULL', commentId).toArray()[0]
    if (!comment) return commentNotFound
    const scope = itemScope(sql, person, comment.target_type, comment.target_id)
    if (isFailure(scope)) return commentNotFound
    if (scope.room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    const at = Date.now()
    if (content === null) {
      if (comment.created_by !== person.id && !can(scope.room.role, 'item.edit')) return forbidden
      const ids = [commentId, ...sql.exec<{ id: number }>('SELECT id FROM rt_comments WHERE parent_id = ?', commentId).toArray().map(row => row.id)]
      const list = ids.map(() => '?').join(', ')
      deleteCheers(sql, 'comment', ids)
      sql.exec(`DELETE FROM rt_mentions WHERE source_type = 'comment' AND source_id IN (${list})`, ...ids)
      sql.exec(`DELETE FROM rt_notifications WHERE target_type = 'comment' AND target_id IN (${list})`, ...ids)
      sql.exec(`UPDATE rt_files SET deleted_at = ? WHERE target_type = 'comment' AND target_id IN (${list}) AND deleted_at IS NULL`, at, ...ids)
      sql.exec('DELETE FROM rt_comments WHERE id = ?', commentId)
      logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: 'comment.delete', targetType: ITEM_ACTIVITY[comment.target_type], targetId: comment.target_id, summary: { name: scope.name } }, at)
      return { success: true }
    }
    if (comment.created_by !== person.id) return forbidden
    sql.exec('UPDATE rt_comments SET content = ?, content_text = ?, updated_at = ? WHERE id = ?', JSON.stringify(content.doc), content.text, at, commentId)
    const mentioned = saveMentions(sql, scope, commentId, content)
    notify(sql, { kind: 'mention', userIds: mentioned, actorId: person.id, targetType: 'comment', targetId: commentId, roomId: scope.room.id, link: scope.link,
      summary: { name: scope.name, text: content.text.slice(0, 140) } }, at)
    changed(sql, { t: 'room', roomId: scope.room.id, what: scope.what, ...(scope.item ? { item: scope.item } : {}) })
    return { success: true }
  })
}

