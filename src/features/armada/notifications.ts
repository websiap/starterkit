// In-app notifications (docs/armada/SPEC.md 12), written in the transaction of the change they report (the approach of
// usecase/urunjawab). Runs only inside the Durable Object.
import { NOTIFICATION_LIMIT, type NotificationItem, type NotificationKind } from './contract'
import { nameOf, viewerOf } from './people'
import { iso } from './time'

type News = { kind: NotificationKind; bookingId: number; actorId: number; now: number }

/** Tells people, never the actor and never a switched-off account, and keeps each one's newest 100. */
function tell(sql: SqlStorage, who: { where: string; params: number[] }, { kind, bookingId, actorId, now }: News) {
  const told = sql.exec<{ user_id: number }>(`INSERT INTO armada_notifications (user_id, booking_id, kind, actor_id, created_at)
    SELECT id, ?, ?, ?, ? FROM users WHERE active = 1 AND id <> ? AND ${who.where} RETURNING user_id`, bookingId, kind, actorId, iso(now), actorId, ...who.params).toArray()
  for (const { user_id } of told) {
    sql.exec('DELETE FROM armada_notifications WHERE user_id = ? AND id <= (SELECT id FROM armada_notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)', user_id, user_id, NOTIFICATION_LIMIT)
  }
}
export const tellPerson = (sql: SqlStorage, userId: number, news: News) => tell(sql, { where: 'id = ?', params: [userId] }, news)
export const tellAdmins = (sql: SqlStorage, news: News) => tell(sql, { where: "role = 'admin'", params: [] }, news)

export const unreadCount = (sql: SqlStorage, userId: number) =>
  sql.exec<{ unread: number }>('SELECT count(*) AS unread FROM armada_notifications WHERE user_id = ? AND read_at IS NULL', userId).one()

/** Newest first. A rejection or cancellation carries its reason, taken from the history line of the same moment. */
export function listNotifications(sql: SqlStorage, userId: number): NotificationItem[] {
  type Row = { id: number; kind: NotificationKind; created_at: string; read_at: string | null; booking_id: number; car: string; starts_at: string; ends_at: string; user_id: number; username: string; display_name: string | null; actor_id: number | null; actor_username: string | null; actor_name: string | null; reason: string | null }
  const viewer = viewerOf(sql, userId)
  return sql.exec<Row>(`SELECT n.id, n.kind, n.created_at, n.read_at, n.booking_id, c.name AS car, b.starts_at, b.ends_at, b.user_id, u.username, u.display_name, n.actor_id, a.username AS actor_username, a.display_name AS actor_name,
      CASE WHEN n.kind IN ('rejected', 'cancelled') THEN (SELECT l.note FROM armada_booking_logs l WHERE l.booking_id = n.booking_id AND l.action = n.kind AND l.created_at = n.created_at LIMIT 1) END AS reason
    FROM armada_notifications n JOIN armada_bookings b ON b.id = n.booking_id JOIN armada_cars c ON c.id = b.car_id JOIN users u ON u.id = b.user_id LEFT JOIN users a ON a.id = n.actor_id
    WHERE n.user_id = ? ORDER BY n.id DESC`, userId).toArray().map((row) => ({
    id: row.id, kind: row.kind, at: row.created_at, unread: row.read_at === null, reason: row.reason,
    actor: row.actor_id === null ? 'Admin' : nameOf({ id: row.actor_id, username: row.actor_username!, display_name: row.actor_name }, viewer),
    booking: { id: row.booking_id, car: row.car, starts_at: row.starts_at, ends_at: row.ends_at, booker: nameOf({ ...row, id: row.user_id }, viewer) },
  }))
}

/** Marks one of the person's own as read, or everything up to `until`, so that one arriving meanwhile stays unread. */
export function readNotifications(sql: SqlStorage, userId: number, which: { id: number } | { until: number }, now = Date.now()): { unread: number } {
  const [compare, id] = 'id' in which ? ['=', which.id] : ['<=', which.until]
  sql.exec(`UPDATE armada_notifications SET read_at = ? WHERE user_id = ? AND id ${compare} ? AND read_at IS NULL`, iso(now), userId, id)
  return unreadCount(sql, userId)
}
