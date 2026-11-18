// Comments on cards, with one level of replies (Cicle's "discussions"), mentions, and cheers. Only the author edits;
// the author or a room leader deletes, which removes the replies, their cheers, and mentions. Runs inside the Durable
// Object.
import { can } from './access'
import { logActivity } from './activity'
import { cheersFor, deleteCheers } from './cheers'
import type { Failure, Ok } from './contract'
import type { Comment, CommentInput } from './contract-tasks'
import type { Person } from './person'
import type { RichDoc, RichText } from './richtext'
import { asPerson, cardScope, forbidden, isFailure, roomPeople, writableCard, type CardScope, type Storage } from './scope'

const commentNotFound: Failure = { error: 'Komentar tidak ditemukan.', status: 404 }

type CommentRow = { id: number; parent_id: number | null; content: string; created_by: number | null; full_name: string | null; created_at: number; updated_at: number }

export function listComments(storage: Storage, userId: number, cardId: number): Comment[] | Failure {
  return asPerson(storage, userId, person => {
    const scope = cardScope(storage.sql, person, cardId)
    if (isFailure(scope)) return scope
    const rows = storage.sql.exec<CommentRow>(`SELECT c.id, c.parent_id, c.content, c.created_by, m.full_name, c.created_at, c.updated_at
      FROM rt_comments c LEFT JOIN rt_members m ON m.user_id = c.created_by
      WHERE c.target_type = 'card' AND c.target_id = ? AND c.deleted_at IS NULL ORDER BY c.id`, cardId).toArray()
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

/** Mentions of people who can see the card (others are not told). */
function saveMentions(sql: SqlStorage, scope: CardScope, commentId: number, content: RichText) {
  sql.exec("DELETE FROM rt_mentions WHERE source_type = 'comment' AND source_id = ?", commentId)
  let people = roomPeople(sql, scope.room.id, content.mentions)
  if (scope.card.secret === 1) {
    const allowed = new Set(sql.exec<{ id: number }>(`SELECT user_id AS id FROM rt_card_members WHERE card_id = ?
      UNION SELECT user_id FROM rt_members WHERE role IN ('owner', 'admin')`, scope.card.id).toArray().map(row => row.id))
    people = people.filter(id => allowed.has(id))
  }
  for (const id of people) sql.exec("INSERT OR IGNORE INTO rt_mentions (source_type, source_id, user_id) VALUES ('comment', ?, ?)", commentId, id)
}

export function createComment(storage: Storage, userId: number, cardId: number, input: CommentInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = writableCard(sql, person, cardId)
    if (isFailure(scope)) return scope
    if (!can(scope.room.role, 'comment')) return forbidden
    let parentId = input.parentId
    if (parentId !== null) {
      const parent = sql.exec<{ parent_id: number | null }>("SELECT parent_id FROM rt_comments WHERE id = ? AND target_type = 'card' AND target_id = ? AND deleted_at IS NULL", parentId, cardId).toArray()[0]
      if (!parent) return commentNotFound
      // Replies have no replies: answering a reply answers its comment.
      parentId = parent.parent_id ?? parentId
    }
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_comments (room_id, target_type, target_id, parent_id, content, content_text, created_by, created_at, updated_at)
      VALUES (?, 'card', ?, ?, ?, ?, ?, ?, ?) RETURNING id`, scope.room.id, cardId, parentId, JSON.stringify(input.content.doc), input.content.text, person.id, at, at).one().id
    saveMentions(sql, scope, id, input.content)
    logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: parentId ? 'comment.reply' : 'comment.create', targetType: 'card', targetId: cardId,
      summary: { name: scope.card.name, text: input.content.text.slice(0, 140) } }, at)
    return { id }
  })
}

function commentScope(sql: SqlStorage, person: Person, commentId: number) {
  const comment = sql.exec<{ id: number; target_id: number; created_by: number | null }>("SELECT id, target_id, created_by FROM rt_comments WHERE id = ? AND target_type = 'card' AND deleted_at IS NULL", commentId).toArray()[0]
  if (!comment) return commentNotFound
  const scope = writableCard(sql, person, comment.target_id)
  if (isFailure(scope)) return scope.status === 404 ? commentNotFound : scope
  return { comment, scope }
}

/** Edits my comment (content) or deletes it (null). */
export function changeComment(storage: Storage, userId: number, commentId: number, content: RichText | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const found = commentScope(sql, person, commentId)
    if (isFailure(found)) return found
    const { comment, scope } = found
    const at = Date.now()
    if (content === null) {
      if (comment.created_by !== person.id && !can(scope.room.role, 'item.edit')) return forbidden
      const ids = [commentId, ...sql.exec<{ id: number }>('SELECT id FROM rt_comments WHERE parent_id = ?', commentId).toArray().map(row => row.id)]
      deleteCheers(sql, 'comment', ids)
      sql.exec(`DELETE FROM rt_mentions WHERE source_type = 'comment' AND source_id IN (${ids.map(() => '?').join(', ')})`, ...ids)
      sql.exec(`UPDATE rt_files SET deleted_at = ? WHERE target_type = 'comment' AND target_id IN (${ids.map(() => '?').join(', ')}) AND deleted_at IS NULL`, at, ...ids)
      sql.exec('DELETE FROM rt_comments WHERE id = ?', commentId)
      logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: 'comment.delete', targetType: 'card', targetId: scope.card.id, summary: { name: scope.card.name } }, at)
      return { success: true }
    }
    if (comment.created_by !== person.id) return forbidden
    sql.exec('UPDATE rt_comments SET content = ?, content_text = ?, updated_at = ? WHERE id = ?', JSON.stringify(content.doc), content.text, at, commentId)
    saveMentions(sql, scope, commentId, content)
    return { success: true }
  })
}
