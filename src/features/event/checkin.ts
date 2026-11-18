// Check-in (SPEC: "Daftar check-in"): the organizer's lists, and the check-in app behind each list's link. Staff
// without an account open the link and enter its access code once; that gives a session token (short-lived table).
// Signed-in staff (the route checks the session) need no code. Runs inside the Durable Object; every check-in is one
// synchronous write, so two phones scanning the same ticket cannot both let it in.
import { displayAnswer } from './answers'
import { eventSettings, parseLocal, type CheckinApp, type CheckinAttendee, type CheckinEntry, type CheckinList, type CheckinListInput, type CheckinListState, type CheckinStats, type ScanResult } from './contract'
import { formatRange } from './format'
import { STATUS_NOW } from './holds'
import { toUtc, type Timezone } from './recurrence'

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const random = (length: number, alphabet = ALPHABET) => Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => alphabet[b % alphabet.length]).join('')
const pin = () => String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0')
function newCode(sql: SqlStorage) {
  let code = ''
  do code = random(12); while (sql.exec('SELECT 1 FROM event_checkin_lists WHERE code = ?', code).toArray().length)
  return code
}

type ListRow = { id: number; event_id: number; name: string; description: string; ticket_type_ids: string | null; date_id: number | null; opens_at: string | null; closes_at: string | null
  code: string; access_code: string; show_order: number; show_notes: number; show_answers: number }
type EventRow = { id: number; title: string; timezone: Timezone; kind: 'single' | 'recurring'; settings: string }

const ticketIds = (list: Pick<ListRow, 'ticket_type_ids'>): number[] | null => list.ticket_type_ids ? JSON.parse(list.ticket_type_ids) as number[] : null
const stateOf = (list: Pick<ListRow, 'opens_at' | 'closes_at'>, now: string): CheckinListState =>
  list.opens_at && now < list.opens_at ? 'not_open' : list.closes_at && now >= list.closes_at ? 'closed' : 'active'
const eventOf = (sql: SqlStorage, id: number) => sql.exec<EventRow>('SELECT id, title, timezone, kind, settings FROM events WHERE id = ?', id).toArray()[0] ?? null

/** Order statuses whose attendees may enter: completed, and waiting ones when the event lets unpaid orders in. */
const admitted = (event: EventRow) => eventSettings(event.settings).unpaid_checkin ? `('completed', 'awaiting_transfer', 'awaiting_payment')` : `('completed')`

/** The attendees a list lets in (optionally on one date): `a` joined with its order `o` and item `i`. */
function scope(list: ListRow, event: EventRow, dateId: number | null) {
  const where = [`a.event_id = ?`, `a.status = 'active'`, `${STATUS_NOW} IN ${admitted(event)}`]
  const params: SqlStorageValue[] = [list.event_id]
  const tickets = ticketIds(list)
  if (tickets) { where.push(`a.ticket_type_id IN (${tickets.map(() => '?').join(', ') || 'NULL'})`); params.push(...tickets) }
  const date = list.date_id ?? dateId
  if (date) { where.push('a.date_id = ?'); params.push(date) }
  return { from: 'event_attendees a JOIN event_orders o ON o.id = a.order_id JOIN event_order_items i ON i.id = a.order_item_id', where: where.join(' AND '), params }
}
/** In SQL: the attendee's latest action on the list (bound as the first parameter). */
const LAST_ACTION = `(SELECT c.action FROM event_checkins c WHERE c.list_id = ? AND c.attendee_id = a.id ORDER BY c.id DESC LIMIT 1)`

function counts(sql: SqlStorage, list: ListRow, event: EventRow, dateId: number | null = null) {
  const s = scope(list, event, dateId)
  return sql.exec<{ total: number; checked_in: number }>(`SELECT count(*) AS total, COALESCE(SUM(${LAST_ACTION} = 'in'), 0) AS checked_in FROM ${s.from} WHERE ${s.where}`, list.id, ...s.params).one()
}

function toList(sql: SqlStorage, row: ListRow, event: EventRow, now: string): CheckinList {
  return { id: row.id, event_id: row.event_id, name: row.name, description: row.description, ticket_type_ids: ticketIds(row), date_id: row.date_id, opens_at: row.opens_at, closes_at: row.closes_at,
    code: row.code, access_code: row.access_code, show_order: row.show_order === 1, show_notes: row.show_notes === 1, show_answers: row.show_answers === 1, state: stateOf(row, now), ...counts(sql, row, event) }
}

// ---- The organizer's lists ----

export function listCheckinLists(sql: SqlStorage, eventId: number, now = new Date().toISOString()): CheckinList[] | null {
  const event = eventOf(sql, eventId)
  if (!event) return null
  return sql.exec<ListRow>('SELECT * FROM event_checkin_lists WHERE event_id = ? ORDER BY id', eventId).toArray().map((row) => toList(sql, row, event, now))
}

/** Every event starts with one list for all its tickets. */
export function createDefaultList(sql: SqlStorage, eventId: number) {
  sql.exec(`INSERT INTO event_checkin_lists (event_id, name, code, access_code) VALUES (?, 'Check-in utama', ?, ?)`, eventId, newCode(sql), pin())
}

/** Duplikat acara: the lists come along with fresh links and codes, pointing at the copy's tickets (`tickets`: old id → new id). */
export function copyLists(sql: SqlStorage, fromEventId: number, toEventId: number, tickets: Map<number, number>) {
  for (const list of sql.exec<ListRow>('SELECT * FROM event_checkin_lists WHERE event_id = ? ORDER BY id', fromEventId).toArray()) {
    const ids = ticketIds(list)?.map((id) => tickets.get(id)).filter((id): id is number => id !== undefined) ?? null
    sql.exec(`INSERT INTO event_checkin_lists (event_id, name, description, ticket_type_ids, code, access_code, show_order, show_notes, show_answers) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      toEventId, list.name, list.description, ids && ids.length ? JSON.stringify(ids) : null, newCode(sql), pin(), list.show_order, list.show_notes, list.show_answers)
  }
}

const localToUtc = (local: string | null, timezone: Timezone) => { if (!local) return null; const { day, time } = parseLocal(local)!; return toUtc(day, time, timezone) }

/** Creates or edits a list. Ticket ids and the date must be the event's. Returns the list, null when missing, or an error. */
export function saveCheckinList(sql: SqlStorage, eventId: number, input: CheckinListInput, listId?: number, now = new Date().toISOString()): CheckinList | string | null {
  const event = eventOf(sql, eventId)
  if (!event) return null
  if (input.ticket_type_ids) {
    const known = new Set(sql.exec<{ id: number }>(`SELECT id FROM event_ticket_types WHERE event_id = ? AND kind = 'ticket'`, eventId).toArray().map((t) => t.id))
    if (input.ticket_type_ids.some((id) => !known.has(id))) return 'Ada tiket yang tidak ditemukan. Muat ulang halaman.'
  }
  if (input.date_id !== null && !sql.exec('SELECT 1 FROM event_dates WHERE id = ? AND event_id = ?', input.date_id, eventId).toArray().length) return 'Jadwal tidak ditemukan.'
  const values = [input.name, input.description, input.ticket_type_ids ? JSON.stringify(input.ticket_type_ids) : null, input.date_id,
    localToUtc(input.opens_at, event.timezone), localToUtc(input.closes_at, event.timezone), input.show_order ? 1 : 0, input.show_notes ? 1 : 0, input.show_answers ? 1 : 0]
  let id = listId
  if (id === undefined) {
    id = sql.exec<{ id: number }>(`INSERT INTO event_checkin_lists (event_id, name, description, ticket_type_ids, date_id, opens_at, closes_at, show_order, show_notes, show_answers, code, access_code)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, eventId, ...values, newCode(sql), pin()).one().id
  } else if (!sql.exec(`UPDATE event_checkin_lists SET name = ?, description = ?, ticket_type_ids = ?, date_id = ?, opens_at = ?, closes_at = ?, show_order = ?, show_notes = ?, show_answers = ?, updated_at = ${NOW}
      WHERE id = ? AND event_id = ? RETURNING id`, ...values, id, eventId).toArray().length) return null
  return toList(sql, sql.exec<ListRow>('SELECT * FROM event_checkin_lists WHERE id = ?', id).one(), event, now)
}

/** A new access code; staff signed in with the old one are signed out. */
export function resetAccessCode(sql: SqlStorage, eventId: number, listId: number): { access_code: string } | null {
  const code = pin()
  if (!sql.exec('UPDATE event_checkin_lists SET access_code = ? WHERE id = ? AND event_id = ? RETURNING id', code, listId, eventId).toArray().length) return null
  sql.exec('DELETE FROM event_checkin_sessions WHERE list_id = ?', listId)
  return { access_code: code }
}

/** Deletes a list and its check-ins. The last list of an event stays. */
export function deleteCheckinList(sql: SqlStorage, eventId: number, listId: number): true | string | null {
  if (!sql.exec('SELECT 1 FROM event_checkin_lists WHERE id = ? AND event_id = ?', listId, eventId).toArray().length) return null
  if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM event_checkin_lists WHERE event_id = ?', eventId).one().n <= 1) return 'Setiap acara butuh setidaknya satu daftar check-in.'
  sql.exec('DELETE FROM event_checkin_lists WHERE id = ?', listId)
  return true
}

/** An attendee's check-ins and check-outs on every list, newest first. */
export function checkinsOf(sql: SqlStorage, eventId: number, attendeeId: number): CheckinEntry[] {
  return sql.exec<CheckinEntry>(`SELECT c.id, l.name AS list, c.action, c.actor, c.created_at FROM event_checkins c JOIN event_checkin_lists l ON l.id = c.list_id
    WHERE c.attendee_id = ? AND l.event_id = ? ORDER BY c.id DESC LIMIT 100`, attendeeId, eventId).toArray()
}

// ---- The check-in app ----

/** Who calls the app: signed-in staff (checked by the route), or the holder of a session from the access code. */
export type CheckinWho = { staff: true; actor: string } | { staff: false; token: string }
type Access = { list: ListRow; event: EventRow; staff: boolean; actor: string }

const listByCode = (sql: SqlStorage, code: string) => sql.exec<ListRow>('SELECT * FROM event_checkin_lists WHERE code = ?', code.toUpperCase()).toArray()[0] ?? null

function access(sql: SqlStorage, code: string, who: CheckinWho, now: string): Access | null {
  const list = listByCode(sql, code)
  if (!list) return null
  const event = eventOf(sql, list.event_id)!
  if (who.staff) return { list, event, staff: true, actor: who.actor }
  const session = sql.exec<{ actor: string }>('SELECT actor FROM event_checkin_sessions WHERE token = ? AND list_id = ? AND expires_at > ?', who.token, list.id, now).toArray()[0]
  return session ? { list, event, staff: false, actor: session.actor } : null
}

/** What the link shows before signing in: the list exists, and its event's title. */
export function checkinGate(sql: SqlStorage, code: string): { list: string; event: string } | null {
  const list = listByCode(sql, code)
  return list ? { list: list.name, event: eventOf(sql, list.event_id)!.title } : null
}

export const PIN_ATTEMPTS = 10
const PIN_WINDOW_MS = 15 * 60_000
const SESSION_MS = 7 * 86_400_000

/**
 * The access code typed on the link. Wrong codes count against the caller (`key`, an IP): after 10 in 15 minutes the
 * link refuses even the right one for a while. Gives a session token for 7 days (or until the code is reset).
 */
export function checkinLogin(sql: SqlStorage, code: string, accessCode: string, name: string, key: string, nowMs = Date.now()): { token: string } | 'wrong' | 'locked' | null {
  const list = listByCode(sql, code)
  if (!list) return null
  const rateKey = `checkin-pin:${key}`
  sql.exec('DELETE FROM event_rate WHERE reset_at <= ?', nowMs)
  if ((sql.exec<{ count: number }>('SELECT count FROM event_rate WHERE key = ?', rateKey).toArray()[0]?.count ?? 0) >= PIN_ATTEMPTS) return 'locked'
  let diff = accessCode.length ^ list.access_code.length
  for (let i = 0; i < list.access_code.length; i++) diff |= list.access_code.charCodeAt(i) ^ (accessCode.charCodeAt(i) || 0)
  if (diff !== 0) {
    sql.exec('INSERT INTO event_rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1', rateKey, nowMs + PIN_WINDOW_MS)
    return 'wrong'
  }
  const now = new Date(nowMs).toISOString()
  sql.exec('DELETE FROM event_checkin_sessions WHERE expires_at <= ?', now)
  const token = random(32, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789')
  sql.exec('INSERT INTO event_checkin_sessions (token, list_id, actor, expires_at) VALUES (?, ?, ?, ?)', token, list.id, name ? `${name} (tautan)` : 'Petugas (tautan)', new Date(nowMs + SESSION_MS).toISOString())
  return { token }
}

export function checkinApp(sql: SqlStorage, code: string, who: CheckinWho, now = new Date().toISOString()): CheckinApp | null {
  const a = access(sql, code, who, now)
  if (!a) return null
  const { list, event } = a
  const tickets = ticketIds(list)
  return {
    list: { name: list.name, description: list.description, state: stateOf(list, now), opens_at: list.opens_at, closes_at: list.closes_at, date_id: list.date_id },
    event: { title: event.title, timezone: event.timezone, kind: event.kind },
    dates: sql.exec<CheckinApp['dates'][number]>(`SELECT id, starts_at, ends_at, label FROM event_dates WHERE event_id = ? AND status = 'active' ${list.date_id ? 'AND id = ?' : ''} ORDER BY starts_at LIMIT 400`,
      ...(list.date_id ? [event.id, list.date_id] : [event.id])).toArray(),
    tickets: sql.exec<{ id: number; name: string }>(`SELECT id, name FROM event_ticket_types WHERE event_id = ? AND kind = 'ticket' ORDER BY sort, id`, event.id).toArray()
      .filter((t) => !tickets || tickets.includes(t.id)),
    staff: a.staff, actor: a.actor,
  }
}

type AttendeeRow = { id: number; code: string; name: string; email: string; phone: string; notes: string; status: string; event_id: number; date_id: number; ticket_type_id: number
  ticket: string; order_code: string; order_name: string; order_status: string; date_starts_at: string; date_ends_at: string; last_action: string | null; last_at: string | null }
const ATTENDEE = `SELECT a.id, a.code, a.name, a.email, a.phone, a.notes, a.status, a.event_id, a.date_id, a.ticket_type_id, i.name AS ticket, o.code AS order_code, o.name AS order_name,
    ${STATUS_NOW} AS order_status, d.starts_at AS date_starts_at, d.ends_at AS date_ends_at,
    (SELECT c.action FROM event_checkins c WHERE c.list_id = ?1 AND c.attendee_id = a.id ORDER BY c.id DESC LIMIT 1) AS last_action,
    (SELECT c.created_at FROM event_checkins c WHERE c.list_id = ?1 AND c.attendee_id = a.id ORDER BY c.id DESC LIMIT 1) AS last_at
  FROM event_attendees a JOIN event_orders o ON o.id = a.order_id JOIN event_order_items i ON i.id = a.order_item_id JOIN event_dates d ON d.id = a.date_id`

/** Why the attendee may not check in through the list now, or null. */
function refusal(a: AttendeeRow, { list, event }: Access, now: string): string | null {
  const state = stateOf(list, now)
  if (state === 'not_open') return 'Check-in daftar ini belum dibuka.'
  if (state === 'closed') return 'Check-in daftar ini sudah ditutup.'
  if (a.status === 'cancelled') return 'Tiket ini sudah dibatalkan.'
  if (['cancelled', 'expired', 'needs_refund'].includes(a.order_status)) return 'Pesanan tiket ini tidak aktif (dibatalkan atau kedaluwarsa).'
  if (a.order_status !== 'completed' && !eventSettings(event.settings).unpaid_checkin) return 'Pesanan belum lunas. Minta pemesan menyelesaikan pembayaran.'
  const tickets = ticketIds(list)
  if (tickets && !tickets.includes(a.ticket_type_id)) return `Tiket ${a.ticket} tidak termasuk daftar ini.`
  const otherDate = list.date_id !== null ? a.date_id !== list.date_id
    // A list for every date of a recurring event lets a ticket in on its own day: from 12 hours before to 6 hours after.
    : event.kind === 'recurring' && (Date.parse(now) < Date.parse(a.date_starts_at) - 12 * 3_600_000 || Date.parse(now) > Date.parse(a.date_ends_at) + 6 * 3_600_000)
  if (otherDate) return `Tiket untuk jadwal ${formatRange(a.date_starts_at, a.date_ends_at, event.timezone)}.`
  return null
}

/** The attendee's answers and their order's, for staff who may see them. */
const answersFor = (sql: SqlStorage, attendeeId: number) => sql.exec<{ title: string; value: string }>(`SELECT q.title, x.value FROM event_answers x JOIN event_questions q ON q.id = x.question_id
  WHERE x.attendee_id = ?1 OR (x.attendee_id IS NULL AND x.order_id = (SELECT order_id FROM event_attendees WHERE id = ?1)) ORDER BY q.applies_to = 'attendee', q.sort, q.id`, attendeeId)
  .toArray().map((r) => ({ title: r.title, value: displayAnswer(r.value) }))

function view(sql: SqlStorage, a: AttendeeRow, acc: Access, now: string): CheckinAttendee {
  const showOrder = acc.staff || acc.list.show_order === 1
  return {
    id: a.id, code: a.code, name: a.name, ticket: a.ticket, date_starts_at: a.date_starts_at,
    status: a.status === 'cancelled' || ['cancelled', 'expired', 'needs_refund'].includes(a.order_status) ? 'cancelled' : a.order_status === 'completed' ? 'active' : 'unpaid',
    refusal: refusal(a, acc, now), checked_in_at: a.last_action === 'in' ? a.last_at : null,
    ...(showOrder ? { email: a.email, phone: a.phone, order_code: a.order_code, order_name: a.order_name } : {}),
    ...(acc.staff || acc.list.show_notes === 1 ? { notes: a.notes } : {}),
    ...(acc.staff || acc.list.show_answers === 1 ? { answers: answersFor(sql, a.id) } : {}),
  }
}

const attendeeIn = (sql: SqlStorage, acc: Access, where: string, ...params: SqlStorageValue[]) =>
  sql.exec<AttendeeRow>(`${ATTENDEE} WHERE a.event_id = ?2 AND ${where}`, acc.list.id, acc.event.id, ...params).toArray()[0] ?? null

/**
 * A scanned (or typed) ticket code: lets it in, says it is already in (and since when), or says why not. Returns the
 * list id whose screens to tell, with the result.
 */
export function scan(sql: SqlStorage, code: string, who: CheckinWho, ticketCode: string, now = new Date().toISOString()): { result: ScanResult; listId: number } | null {
  const acc = access(sql, code, who, now)
  if (!acc) return null
  const clean = ticketCode.trim().toUpperCase().replace(/^.*\//, '')
  const row = /^[A-Z0-9]{6,20}$/.test(clean) ? attendeeIn(sql, acc, 'a.code = ?3', clean) : null
  if (!row) return { listId: acc.list.id, result: { result: 'refused', message: 'Tiket tidak dikenal untuk acara ini.', attendee: null } }
  return { listId: acc.list.id, result: record(sql, acc, row, 'in', now) }
}

/** Check in or out by hand, from search. */
export function setCheckin(sql: SqlStorage, code: string, who: CheckinWho, attendeeId: number, action: 'in' | 'out', now = new Date().toISOString()): { result: ScanResult; listId: number } | null {
  const acc = access(sql, code, who, now)
  if (!acc) return null
  const row = attendeeIn(sql, acc, 'a.id = ?3', attendeeId)
  if (!row) return null
  return { listId: acc.list.id, result: record(sql, acc, row, action, now) }
}

function record(sql: SqlStorage, acc: Access, row: AttendeeRow, action: 'in' | 'out', now: string): ScanResult {
  const current = view(sql, row, acc, now)
  if (action === 'out') {
    if (row.last_action !== 'in') return { result: 'refused', message: 'Peserta ini belum check-in.', attendee: current }
    sql.exec('INSERT INTO event_checkins (list_id, attendee_id, action, actor, created_at) VALUES (?, ?, ?, ?, ?)', acc.list.id, row.id, 'out', acc.actor, now)
    return { result: 'out', message: 'Check-out tercatat.', attendee: { ...current, checked_in_at: null } }
  }
  if (current.refusal) return { result: 'refused', message: current.refusal, attendee: current }
  if (row.last_action === 'in') return { result: 'already', message: 'Sudah check-in sebelumnya.', attendee: current }
  sql.exec('INSERT INTO event_checkins (list_id, attendee_id, action, actor, created_at) VALUES (?, ?, ?, ?, ?)', acc.list.id, row.id, 'in', acc.actor, now)
  return { result: 'in', message: 'Berhasil masuk.', attendee: { ...current, checked_in_at: now } }
}

/** Cari: by name, email, WhatsApp, ticket code, or order code, among the event's attendees (also ones this list refuses, to say why). */
export function searchAttendees(sql: SqlStorage, code: string, who: CheckinWho, q: string, now = new Date().toISOString()): CheckinAttendee[] | null {
  const acc = access(sql, code, who, now)
  if (!acc) return null
  const term = q.trim().slice(0, 100)
  if (term.length < 2) return []
  const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`
  return sql.exec<AttendeeRow>(`${ATTENDEE} WHERE a.event_id = ?2 AND NOT (o.payment_method IS NULL AND o.status IN ('reserved', 'cancelled', 'expired'))
      AND (a.name LIKE ?3 ESCAPE '\\' OR a.email LIKE ?3 ESCAPE '\\' OR a.phone LIKE ?3 ESCAPE '\\' OR a.code LIKE ?3 ESCAPE '\\' OR o.code LIKE ?3 ESCAPE '\\' OR o.name LIKE ?3 ESCAPE '\\')
      ${acc.list.date_id ? 'AND a.date_id = ?4' : ''} ORDER BY a.name COLLATE NOCASE LIMIT 30`, acc.list.id, acc.event.id, like, ...(acc.list.date_id ? [acc.list.date_id] : [])).toArray()
    .map((row) => view(sql, row, acc, now))
}

/** Statistik: progress, per ticket, check-ins per minute over the last 30 minutes, and the latest ones. */
export function checkinStats(sql: SqlStorage, code: string, who: CheckinWho, dateId: number | null, nowMs = Date.now()): CheckinStats | null {
  const now = new Date(nowMs).toISOString()
  const acc = access(sql, code, who, now)
  if (!acc) return null
  const { list, event } = acc
  const s = scope(list, event, dateId)
  const tickets = sql.exec<CheckinStats['tickets'][number]>(`SELECT a.ticket_type_id AS id, t.name, count(*) AS total, COALESCE(SUM(${LAST_ACTION} = 'in'), 0) AS checked_in
    FROM ${s.from} JOIN event_ticket_types t ON t.id = a.ticket_type_id WHERE ${s.where} GROUP BY a.ticket_type_id ORDER BY t.sort, t.id`, list.id, ...s.params).toArray()
  const since = nowMs - 30 * 60_000
  const perMinute = Array.from({ length: 30 }, () => 0)
  for (const { created_at } of sql.exec<{ created_at: string }>(`SELECT created_at FROM event_checkins WHERE list_id = ? AND action = 'in' AND created_at > ?`, list.id, new Date(since).toISOString())) {
    perMinute[Math.min(29, Math.floor((Date.parse(created_at) - since) / 60_000))]!++
  }
  const date = list.date_id ?? dateId
  return {
    total: tickets.reduce((sum, t) => sum + t.total, 0), checked_in: tickets.reduce((sum, t) => sum + t.checked_in, 0), tickets, per_minute: perMinute,
    recent: sql.exec<CheckinStats['recent'][number]>(`SELECT a.name, i.name AS ticket, c.action, c.actor, c.created_at AS at FROM event_checkins c
      JOIN event_attendees a ON a.id = c.attendee_id JOIN event_order_items i ON i.id = a.order_item_id WHERE c.list_id = ? ${date ? 'AND a.date_id = ?' : ''} ORDER BY c.id DESC LIMIT 10`,
      ...(date ? [list.id, date] : [list.id])).toArray(),
  }
}

/** The check-in app's socket: `/api/publik/checkin/:code/live` (the route checked who may open it). Says "changed" after each check-in. */
export function openCheckinSocket(state: DurableObjectState, sql: SqlStorage, request: Request): Response {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected websocket', { status: 426 })
  const list = listByCode(sql, new URL(request.url).pathname.split('/')[4] ?? '')
  if (!list) return new Response('Not found', { status: 404 })
  const pair = new WebSocketPair()
  state.acceptWebSocket(pair[1], ['event', `checkin:${list.id}`])
  return new Response(null, { status: 101, webSocket: pair[0] })
}

/** Tells a list's open check-in screens to refresh their counts. */
export function notifyList(state: DurableObjectState, listId: number) {
  for (const socket of state.getWebSockets(`checkin:${listId}`)) { try { socket.send('{"type":"changed"}') } catch { /* closed */ } }
}

/** Whether `who` may use the list's app (for its socket). */
export const checkinAllowed = (sql: SqlStorage, code: string, who: CheckinWho) => access(sql, code, who, new Date().toISOString()) !== null
