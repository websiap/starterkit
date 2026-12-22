// Where a reader stopped in an article. Runs inside the Durable Object.
import { ownsBookmark } from './bookmarks'
import type { ReadingProgress, ReadingProgressUpdate } from './contract'
import { notFound, type Failure } from './failure'

export function getProgress(sql: SqlStorage, userId: number, bookmarkId: string): ReadingProgress | Failure {
  if (!ownsBookmark(sql, userId, bookmarkId)) return notFound('Bookmark')
  return sql.exec<ReadingProgress>(`SELECT position AS readingProgressOffset, anchor AS readingProgressAnchor, percent AS readingProgressPercent
    FROM kp_reading_progress WHERE bookmark_id = ? AND user_id = ?`, bookmarkId, userId).toArray()[0]
    ?? { readingProgressOffset: null, readingProgressAnchor: null, readingProgressPercent: null }
}

export function saveProgress(sql: SqlStorage, userId: number, { bookmarkId, offset, anchor, percent }: ReadingProgressUpdate): null | Failure {
  if (!ownsBookmark(sql, userId, bookmarkId)) return notFound('Bookmark')
  if (!sql.exec('SELECT 1 FROM kp_links WHERE bookmark_id = ?', bookmarkId).toArray().length) return { error: 'BAD_REQUEST', message: 'This bookmark is not a link.' }
  sql.exec(`INSERT INTO kp_reading_progress (bookmark_id, user_id, position, anchor, percent, modified_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET position = excluded.position, anchor = excluded.anchor, percent = excluded.percent, modified_at = excluded.modified_at`,
    bookmarkId, userId, offset, anchor, percent, new Date().toISOString())
  return null
}
