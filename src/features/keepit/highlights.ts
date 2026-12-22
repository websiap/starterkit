// Passages a user marked in an article. Runs inside the Durable Object.
import { ownerError, seesBookmark } from './access'
import type { Highlight, HighlightPage, HighlightQuery, HighlightUpdate, NewHighlight } from './contract'
import { notFound, type Failure } from './failure'
import { newId } from './ids'

type Row = {
  id: string; user_id: number; bookmark_id: string; start_offset: number; end_offset: number; color: Highlight['color']
  text: string | null; prefix: string | null; suffix: string | null; note: string | null; created_at: string
}
const present = (row: Row): Highlight => ({
  id: row.id, userId: String(row.user_id), bookmarkId: row.bookmark_id, startOffset: row.start_offset, endOffset: row.end_offset, color: row.color,
  text: row.text, prefix: row.prefix, suffix: row.suffix, note: row.note, createdAt: new Date(row.created_at),
})

/** Everybody's who marked something in it. A note is only for who wrote it. */
export function highlightsOf(sql: SqlStorage, userId: number, bookmarkId: string): Highlight[] | Failure {
  if (!seesBookmark(sql, userId, bookmarkId)) return notFound('Bookmark')
  return sql.exec<Row>('SELECT * FROM kp_highlights WHERE bookmark_id = ? ORDER BY created_at DESC, id DESC', bookmarkId).toArray()
    .map(row => present(row.user_id === userId ? row : { ...row, note: null }))
}

/** All of a user's highlights, the newest first, each with the bookmark it is in. */
export function allHighlights(sql: SqlStorage, userId: number, { cursor, limit, color }: HighlightQuery): HighlightPage {
  const where = ['h.user_id = ?']
  const params: (string | number)[] = [userId]
  if (color) { where.push('h.color = ?'); params.push(color) }
  if (cursor) { where.push('(h.created_at, h.id) < (?, ?)'); params.push(cursor.createdAt.toISOString(), cursor.id) }
  const rows = sql.exec<Row & { title: string | null; url: string | null }>(`SELECT h.*,
      coalesce(nullif(trim(b.title), ''), nullif(trim(l.title), ''), l.url, a.file_name) AS title, coalesce(l.url, x.source_url, a.source_url) AS url
    FROM kp_highlights h JOIN kp_bookmarks b ON b.id = h.bookmark_id LEFT JOIN kp_links l ON l.bookmark_id = b.id LEFT JOIN kp_texts x ON x.bookmark_id = b.id
      LEFT JOIN kp_assets a ON a.bookmark_id = b.id AND a.type = 'bookmarkAsset'
    WHERE ${where.join(' AND ')} ORDER BY h.created_at DESC, h.id DESC LIMIT ?`, ...params, limit + 1).toArray()
  const highlights = rows.slice(0, limit).map(row => ({ ...present(row), bookmark: { title: row.title, url: row.url } }))
  const last = highlights.at(-1)
  return { highlights, nextCursor: rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null }
}

export function createHighlight(sql: SqlStorage, userId: number, input: NewHighlight): Highlight | Failure {
  const error = ownerError(sql, userId, input.bookmarkId)
  if (error) return error
  return present(sql.exec<Row>(`INSERT INTO kp_highlights (id, user_id, bookmark_id, start_offset, end_offset, color, text, prefix, suffix, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`, newId(), userId, input.bookmarkId, input.startOffset, input.endOffset, input.color,
    input.text, input.prefix, input.suffix, input.note, new Date().toISOString()).one())
}

export function updateHighlight(sql: SqlStorage, userId: number, { highlightId, color, note }: HighlightUpdate): Highlight | Failure {
  const row = sql.exec<Row>('SELECT * FROM kp_highlights WHERE id = ? AND user_id = ?', highlightId, userId).toArray()[0]
  if (!row) return notFound('Highlight')
  return present(sql.exec<Row>('UPDATE kp_highlights SET color = ?, note = ? WHERE id = ? RETURNING *', color ?? row.color, note === undefined ? row.note : note, highlightId).one())
}

export function deleteHighlight(sql: SqlStorage, userId: number, highlightId: string): Highlight | Failure {
  const row = sql.exec<Row>('DELETE FROM kp_highlights WHERE id = ? AND user_id = ? RETURNING *', highlightId, userId).toArray()[0]
  return row ? present(row) : notFound('Highlight')
}
