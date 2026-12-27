// Moving and cancelling dates that have orders (SPEC: "Moving or cancelling a date"): the numbers the organizer sees
// first, the write itself, and who email cannot reach. Moving writes no order (notices.ts works the notice out);
// cancelling changes all orders of a date in one statement. The emails are queued later, in batches (mails.ts).
// Runs inside the Durable Object, synchronously.
import type { ChangeContact, DateChange, DateImpact, FixedTime, MoveInput } from './contract'
import { HOLDS } from './holds'
import { mailsBuyers } from './mails'
import { changesOf, noticeFor, refundable, type ChangeRow } from './notices'
import { fromUtc, toUtc, type Timezone } from './recurrence'

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
/** `?` lists the ids as JSON: a query takes at most 100 parameters. */
const IN_IDS = 'IN (SELECT value FROM json_each(?))'

/** Who changes the date, and the site's address for links in emails to orders that have none. */
export type By = { actor: string; origin: string }
type Event = { id: number; kind: string; timezone: Timezone }
type DateTimes = { id: number; starts_at: string; ends_at: string }

const holding = (sql: SqlStorage, dateId: number, now: string) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM event_orders o WHERE o.date_id = ? AND ${HOLDS}`, dateId, now).one().n
const lastOrder = (sql: SqlStorage) => sql.exec<{ id: number | null }>('SELECT max(id) AS id FROM event_orders').one().id ?? 0

export function dateImpact(sql: SqlStorage, eventId: number, ids: number[], now = new Date().toISOString()): DateImpact | null {
  if (!sql.exec('SELECT 1 FROM events WHERE id = ?', eventId).toArray().length) return null
  const { no_email, listed, ...numbers } = sql.exec<{ orders: number; attendees: number; checked_in: number; paid: number; refund_total: number; reported: number; no_email: number; listed: number }>(`
    SELECT count(*) AS orders, COALESCE(SUM(units), 0) AS attendees, COALESCE(SUM(entered), 0) AS checked_in, COALESCE(SUM(due > 0), 0) AS paid, COALESCE(SUM(due), 0) AS refund_total,
      COALESCE(SUM(status = 'awaiting_transfer' AND payment_reported_at IS NOT NULL), 0) AS reported,
      COALESCE(SUM(status IN ('completed', 'awaiting_transfer')), 0) AS listed, COALESCE(SUM(status IN ('completed', 'awaiting_transfer') AND email = ''), 0) AS no_email
    FROM (SELECT o.status, o.email, o.payment_reported_at, CASE WHEN o.paid_at IS NULL THEN 0 ELSE max(0, o.total - o.refunded) END AS due,
        (SELECT COALESCE(SUM(i.quantity - i.cancelled), 0) FROM event_order_items i WHERE i.order_id = o.id AND i.kind = 'ticket') AS units,
        (SELECT count(*) FROM event_attendees a WHERE a.order_id = o.id AND a.status = 'active' AND (SELECT c.action FROM event_checkins c WHERE c.attendee_id = a.id ORDER BY c.id DESC LIMIT 1) = 'in') AS entered
      FROM event_orders o WHERE o.event_id = ? AND o.date_id ${IN_IDS} AND ${HOLDS})`, eventId, JSON.stringify(ids), now).one()
  const fixed = (query: string, ...params: SqlStorageValue[]) => sql.exec<FixedTime>(`${query} LIMIT 20`, ...params).toArray()
  return {
    ...numbers,
    unreachable: { moved: mailsBuyers(sql, eventId, 'rescheduled') ? no_email : listed, cancelled: mailsBuyers(sql, eventId, 'date_cancelled') ? no_email : listed },
    fixed: {
      tickets: fixed(`SELECT name, sale_starts_at AS "from", sale_ends_at AS "to" FROM event_ticket_types WHERE event_id = ? AND (sale_starts_at IS NOT NULL OR sale_ends_at IS NOT NULL) ORDER BY sort, id`, eventId),
      lists: fixed(`SELECT name, opens_at AS "from", closes_at AS "to" FROM event_checkin_lists WHERE event_id = ? AND (opens_at IS NOT NULL OR closes_at IS NOT NULL) AND (date_id IS NULL OR date_id ${IN_IDS}) ORDER BY id`, eventId, JSON.stringify(ids)),
      promos: fixed(`SELECT code AS name, NULL AS "from", expires_at AS "to" FROM event_promo_codes WHERE event_id = ? AND expires_at IS NOT NULL ORDER BY id`, eventId),
    },
  }
}

/** Orders from before links were kept get one now, for the emails. */
const fillOrigin = (sql: SqlStorage, dateId: number, origin: string) => sql.exec(`UPDATE event_orders SET origin = ? WHERE date_id = ? AND origin = ''`, origin, dateId)

/**
 * Gives dates new times. Dates that have orders need `move`, the organizer's answers. Everything is checked before the
 * first write: an error message means nothing changed. Unpaid transfers never stay held past the new start; manual
 * unpaid orders, held until the date ends, follow the new end.
 */
export function moveDates(sql: SqlStorage, event: Event, dates: (DateTimes & { new_starts_at: string; new_ends_at: string })[], move: MoveInput | null, by: By, nowMs = Date.now()): string | null {
  const now = new Date(nowMs).toISOString()
  const changed = dates.filter((date) => date.new_starts_at !== date.starts_at || date.new_ends_at !== date.ends_at).map((date) => ({ ...date, orders: holding(sql, date.id, now) }))
  const withOrders = changed.filter((date) => date.orders > 0)
  if (withOrders.length && !move) return 'Tanggal ini sudah punya pesanan. Tentukan dulu apa yang diberitahukan ke pembeli. Muat ulang halaman, lalu coba lagi.'
  let until: string | null = null
  if (withOrders.length && move?.notify && move.refund_until) {
    const latest = changed.map((date) => date.new_starts_at).sort().at(-1)!
    if (move.refund_until > fromUtc(latest, event.timezone).day) return 'Hari terakhir meminta refund tidak boleh melewati jadwal baru.'
    until = toUtc(move.refund_until, '23:59', event.timezone)
    if (until <= now || latest <= now) return 'Hari terakhir meminta refund sudah lewat.'
  }
  const byMail = withOrders.length > 0 && move!.notify && mailsBuyers(sql, event.id, 'rescheduled')
  for (const date of changed) {
    sql.exec(`UPDATE event_dates SET starts_at = ?, ends_at = ?, rule_starts_at = CASE WHEN generated = 1 THEN COALESCE(rule_starts_at, starts_at) END, updated_at = ${NOW} WHERE id = ?`, date.new_starts_at, date.new_ends_at, date.id)
    if (!date.orders) continue
    // The last day ends at 23.59, or when this date starts; an offer that would be over already is none.
    const limit = until && (until < date.new_starts_at ? until : date.new_starts_at)
    sql.exec(`INSERT INTO event_date_changes (event_id, date_id, kind, old_starts_at, old_ends_at, new_starts_at, new_ends_at, reason, notify, by_mail, refund_until, last_order_id, mail_done, actor, created_at)
      VALUES (?, ?, 'moved', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, event.id, date.id, date.starts_at, date.ends_at, date.new_starts_at, date.new_ends_at, move!.reason, move!.notify ? 1 : 0, byMail ? 1 : 0,
      limit && limit > now ? limit : null, lastOrder(sql), byMail ? 0 : 1, by.actor, now)
    sql.exec(`UPDATE event_orders SET reserved_until = ?, updated_at = ${NOW} WHERE date_id = ? AND status = 'awaiting_transfer' AND source = 'manual' AND reserved_until = ? AND reserved_until > ?`,
      date.new_ends_at, date.id, date.ends_at, now)
    const soonest = new Date(nowMs + 15 * 60_000).toISOString()
    const cap = date.new_starts_at > soonest ? date.new_starts_at : soonest
    sql.exec(`UPDATE event_orders SET reserved_until = ?, updated_at = ${NOW} WHERE date_id = ? AND status = 'awaiting_transfer' AND source = 'online' AND reserved_until > ?`, cap, date.id, cap)
    if (byMail) fillOrigin(sql, date.id, by.origin)
  }
  return null
}

/**
 * Cancels dates with their orders, in one write: money to return makes an order `needs_refund`, the others are
 * cancelled, and either way their units are free. Returns how many dates changed, or an error when there are orders and
 * the organizer has not confirmed or gives no reason.
 */
export function cancelDates(sql: SqlStorage, eventId: number, ids: number[], { confirmed = false, reason = '' }: { confirmed?: boolean; reason?: string }, by: By, now = new Date().toISOString()): number | string {
  const dates = sql.exec<DateTimes>(`SELECT id, starts_at, ends_at FROM event_dates WHERE event_id = ? AND status = 'active' AND id ${IN_IDS}`, eventId, JSON.stringify(ids)).toArray()
    .map((date) => ({ ...date, orders: holding(sql, date.id, now) }))
  if (!confirmed && dates.some((date) => date.orders > 0)) return 'Tanggal ini sudah punya pesanan. Periksa dulu apa yang terjadi pada pesanannya. Muat ulang halaman, lalu coba lagi.'
  if (!reason && dates.some((date) => date.orders > 0)) return 'Tulis alasan pembatalan untuk pembeli.'
  const byMail = mailsBuyers(sql, eventId, 'date_cancelled')
  for (const date of dates) {
    sql.exec(`UPDATE event_dates SET status = 'cancelled', updated_at = ${NOW} WHERE id = ?`, date.id)
    if (!date.orders) continue
    const { id } = sql.exec<{ id: number }>(`INSERT INTO event_date_changes (event_id, date_id, kind, old_starts_at, old_ends_at, new_starts_at, new_ends_at, reason, by_mail, last_order_id, mail_done, actor, created_at)
      VALUES (?, ?, 'cancelled', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, eventId, date.id, date.starts_at, date.ends_at, date.starts_at, date.ends_at, reason, byMail ? 1 : 0, lastOrder(sql), byMail ? 0 : 1, by.actor, now).one()
    if (byMail) fillOrigin(sql, date.id, by.origin)
    sql.exec(`UPDATE event_orders AS o SET status = CASE WHEN o.paid_at IS NOT NULL AND o.total > o.refunded THEN 'needs_refund' ELSE 'cancelled' END, reserved_until = NULL, date_change_id = ?, updated_at = ${NOW}
      WHERE o.date_id = ? AND ${HOLDS}`, id, date.id, now)
  }
  return dates.length
}

type ContactRow = { id: number; code: string; token: string; name: string; phone: string; email: string; paid_at: string | null; total: number; refunded: number; told_by: string | null; told_at: string | null }

/** The orders a change concerns that email did not reach: no address, no email sent for this change, or one that failed. `orderId`: only that one. */
function contactRows(sql: SqlStorage, change: ChangeRow, now: string, orderId: number | null = null): ContactRow[] {
  const mail = change.kind === 'moved' ? 'rescheduled' : 'date_cancelled'
  const missed = `(${change.by_mail ? `o.email = '' OR EXISTS (SELECT 1 FROM mail_outbox m WHERE m.ref = 'event:order:' || o.id || ':${mail}' AND m.status = 'failed')` : '1'})`
  const from = `o.id, o.code, o.token, o.name, o.phone, o.email, o.paid_at, o.total, o.refunded, k.actor AS told_by, k.created_at AS told_at
    FROM event_orders o LEFT JOIN event_change_contacts k ON k.change_id = ? AND k.order_id = o.id WHERE o.date_id = ? AND (? IS NULL OR o.id = ?)`
  const params = [change.id, change.date_id, orderId, orderId]
  return change.kind === 'moved'
    ? sql.exec<ContactRow>(`SELECT ${from} AND o.id <= ? AND o.status IN ('completed', 'awaiting_transfer') AND ${HOLDS} AND ${missed} ORDER BY o.name COLLATE NOCASE, o.id`, ...params, change.last_order_id, now).toArray()
    : sql.exec<ContactRow>(`SELECT ${from} AND o.date_change_id = ? AND o.payment_method IS NOT NULL AND ${missed} ORDER BY o.name COLLATE NOCASE, o.id`, ...params, change.id).toArray()
}

/** The changes of the last 30 days whose buyers the organizer has to tell another way. Of a date's moves, only the last. */
export function changesToTell(sql: SqlStorage, eventId: number, nowMs = Date.now()): DateChange[] | null {
  if (!sql.exec('SELECT 1 FROM events WHERE id = ?', eventId).toArray().length) return null
  const since = new Date(nowMs - 30 * 86_400_000).toISOString()
  const now = new Date(nowMs).toISOString()
  return sql.exec<ChangeRow>(`SELECT * FROM event_date_changes c WHERE event_id = ? AND created_at >= ? AND notify = 1
      AND (kind = 'cancelled' OR NOT EXISTS (SELECT 1 FROM event_date_changes n WHERE n.date_id = c.date_id AND n.id > c.id AND n.kind = 'moved' AND n.notify = 1)) ORDER BY id DESC LIMIT 50`, eventId, since).toArray()
    .map((change) => {
      const contacts = contactRows(sql, change, now)
      return { id: change.id, kind: change.kind, date_id: change.date_id, from: { starts_at: change.old_starts_at, ends_at: change.old_ends_at }, to: { starts_at: change.new_starts_at, ends_at: change.new_ends_at },
        reason: change.reason, created_at: change.created_at, contacts: contacts.length, waiting: contacts.filter((contact) => contact.told_at === null).length }
    })
    .filter((change) => change.contacts > 0)
}

const changeOf = (sql: SqlStorage, eventId: number, changeId: number) => sql.exec<ChangeRow>('SELECT * FROM event_date_changes WHERE id = ? AND event_id = ?', changeId, eventId).toArray()[0]

/** Those buyers, with what the message to each says. Null for a change that is not this event's. */
export function changeContacts(sql: SqlStorage, eventId: number, changeId: number, now = new Date().toISOString()): ChangeContact[] | null {
  const change = changeOf(sql, eventId, changeId)
  if (!change) return null
  const changes = changesOf(sql, change.date_id)
  const date = sql.exec<{ starts_at: string; ends_at: string }>('SELECT starts_at, ends_at FROM event_dates WHERE id = ?', change.date_id).one()
  return contactRows(sql, change, now).map((order) => {
    const notice = change.kind === 'moved' ? noticeFor(changes, order.id, date) : null
    return { order_id: order.id, code: order.code, token: order.token, name: order.name, phone: order.phone, email: order.email,
      from: { starts_at: notice?.starts_at ?? change.old_starts_at, ends_at: notice?.ends_at ?? change.old_ends_at },
      refund_until: notice?.refund_until && notice.refund_until > now ? notice.refund_until : null, refund: refundable(order), contacted: order.told_at === null ? null : { by: order.told_by ?? '', at: order.told_at } }
  })
}

/** Marks a buyer of the list as told, or takes the mark back. The first mark stays. False when the order is not in the list. */
export function setContacted(sql: SqlStorage, eventId: number, changeId: number, orderId: number, contacted: boolean, actor: string, now = new Date().toISOString()): boolean {
  const change = changeOf(sql, eventId, changeId)
  if (!change || contactRows(sql, change, now, orderId).length === 0) return false
  if (contacted) sql.exec('INSERT OR IGNORE INTO event_change_contacts (change_id, order_id, actor, created_at) VALUES (?, ?, ?, ?)', changeId, orderId, actor, now)
  else sql.exec('DELETE FROM event_change_contacts WHERE change_id = ? AND order_id = ?', changeId, orderId)
  return true
}
