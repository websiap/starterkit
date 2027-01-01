// In-app notifications (docs/urunjawab/SPEC.md, section 10), written in the transaction of what they report (the
// approach of `usecase/ruangtim`, without sockets). Runs only inside the Durable Object.
import { LIMITS, type NotificationItem, type NotificationKind } from './contract'
import { people } from './viewer'

type Input = { userId: number | null; kind: NotificationKind; postId: number; commentId?: number; actorId: number | null; at: string }

/** Tells one person, never about their own action, and keeps their newest 100. */
export function notify(sql: SqlStorage, { userId, kind, postId, commentId, actorId, at }: Input): void {
  if (userId === null || userId === actorId) return
  sql.exec('INSERT INTO uj_notifications (user_id, kind, post_id, comment_id, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', userId, kind, postId, commentId ?? null, actorId, at)
  sql.exec('DELETE FROM uj_notifications WHERE user_id = ? AND id <= (SELECT id FROM uj_notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)', userId, userId, LIMITS.notifications)
}

// What a person can still open; shared by the list, the unread count, and marking read so they cannot drift apart.
const VISIBLE = `FROM uj_notifications n JOIN uj_posts p ON p.id = n.post_id JOIN uj_questions q ON q.post_id = COALESCE(p.question_id, p.id)
  LEFT JOIN uj_comments c ON c.id = n.comment_id
  WHERE n.user_id = ? AND p.status != 'deleted' AND c.deleted_at IS NULL AND (q.listed = 1 OR p.author_id = n.user_id)`

/** Newest first. What points at something the person can no longer open is left out. */
export function listNotifications(sql: SqlStorage, userId: number): NotificationItem[] {
  type Row = { id: number; kind: NotificationKind; actor_id: number | null; post_id: number; comment_id: number | null; created_at: string; read_at: string | null; question_id: number; title: string; slug: string }
  const rows = sql.exec<Row>(`SELECT n.id, n.kind, n.actor_id, n.post_id, n.comment_id, n.created_at, n.read_at, q.post_id AS question_id, q.title, q.slug
    ${VISIBLE} ORDER BY n.id DESC`, userId).toArray()
  // Moderators act for the community: the author of a review is not named.
  const byModerator = (kind: NotificationKind) => kind === 'approved' || kind === 'rejected'
  const person = people(sql, rows.map(row => row.actor_id))
  return rows.map(row => ({
    id: row.id, kind: row.kind, actor: byModerator(row.kind) ? null : person(row.actor_id), post_id: row.post_id, comment_id: row.comment_id,
    question: { id: row.question_id, title: row.title, slug: row.slug }, created_at: row.created_at, unread: row.read_at === null,
  }))
}

/** Marks what is listed up to `lastId` read, so one that arrives later or was hidden stays unread. */
export function markRead(sql: SqlStorage, userId: number, lastId: number): void {
  sql.exec(`UPDATE uj_notifications SET read_at = ? WHERE id IN (SELECT n.id ${VISIBLE} AND n.id <= ? AND n.read_at IS NULL)`, new Date().toISOString(), userId, lastId)
}
export const unreadCount = (sql: SqlStorage, userId: number) =>
  sql.exec<{ n: number }>(`SELECT COUNT(*) AS n ${VISIBLE} AND n.read_at IS NULL`, userId).one().n
