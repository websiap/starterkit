// Who may see or change a bookmark. Runs inside the Durable Object. A bookmark is its owner's: a list shared with
// somebody only lets them see it (docs/keepit/SPEC.md, "Shared lists").
import { notFound, type Failure } from './failure'

const ownsBookmark = (sql: SqlStorage, userId: number, id: string) =>
  sql.exec('SELECT 1 FROM kp_bookmarks WHERE id = ? AND user_id = ?', id, userId).toArray().length !== 0

/** The user's own, or in a list they own or are a member of. An invitation is not enough. */
export const seesBookmark = (sql: SqlStorage, userId: number, id: string) => ownsBookmark(sql, userId, id)
  || sql.exec(`SELECT 1 FROM kp_list_items i JOIN kp_lists l ON l.id = i.list_id LEFT JOIN kp_list_members m ON m.list_id = l.id AND m.user_id = ?1
    WHERE i.bookmark_id = ?2 AND (l.user_id = ?1 OR m.user_id IS NOT NULL) LIMIT 1`, userId, id).toArray().length !== 0

/** Refuses anybody but the owner. */
export function ownerError(sql: SqlStorage, userId: number, id: string): Failure | null {
  if (ownsBookmark(sql, userId, id)) return null
  return seesBookmark(sql, userId, id) ? { error: 'FORBIDDEN', message: 'Only the owner of this bookmark can do this.' } : notFound('Bookmark')
}
