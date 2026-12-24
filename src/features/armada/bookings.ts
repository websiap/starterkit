// Bookings: who sees them, how they start, and how they move on (docs/armada/SPEC.md 5 to 8). Runs only inside the
// Durable Object. Every write checks and saves in one `transactionSync` without an `await`, and reads "now" once.
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { CAR_COLUMNS, getCar, toCar, type CarRow } from './cars'
import { conflict, invalid, isFailure, missing, type Booking, type BookingDetail, type BookingInput, type BookingPage, type Car, type Failure, type LogAction, type LogLine } from './contract'
import { heldDuring, isTaken, MAX_DAYS } from './overlap'
import { actionsFor, isShown, shownStatus, shownWhere, type Action, type Status } from './status'
import { DAY, floorMinute, instantOf, iso } from './time'

type Viewer = { id: number; admin: boolean }
type Row = {
  id: number; user_id: number; car_id: number; starts_at: string; ends_at: string; held_until: string
  purpose: Booking['purpose']; destination: string; distance_km: number | null; status: Status; created_at: string
  username: string; display_name: string | null; car_name: string; car_plate: string; car_available: number
}
const TABLES = 'armada_bookings b JOIN users u ON u.id = b.user_id JOIN armada_cars c ON c.id = b.car_id'
const COLUMNS = `b.id, b.user_id, b.car_id, b.starts_at, b.ends_at, b.held_until, b.purpose, b.destination, b.distance_km, b.status, b.created_at,
  u.username, u.display_name, c.name AS car_name, c.plate AS car_plate, c.available AS car_available`

const noBooking = () => missing('Pesanan tidak ditemukan.')

/** The caller's role, read here so that access never depends on what the Worker passed. */
export const viewerOf = (sql: SqlStorage, userId: number): Viewer => ({
  id: userId, admin: sql.exec("SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND active = 1", userId).toArray().length > 0,
})

/** A login is a phone number: only admins, and the person themselves, ever see it in place of a missing name (SPEC 2). */
export const nameOf = (person: { id: number; username: string; display_name: string | null }, viewer: Viewer) =>
  person.display_name || (viewer.admin || person.id === viewer.id ? person.username : 'Tanpa nama')

function toBooking(row: Row, viewer: Viewer, now: string): Booking {
  const shown = shownStatus(row, now), started = row.starts_at <= now
  return {
    id: row.id,
    car: { id: row.car_id, name: row.car_name, plate: row.car_plate, available: row.car_available === 1 },
    booker: { id: row.user_id, name: nameOf({ ...row, id: row.user_id }, viewer) },
    starts_at: row.starts_at, ends_at: row.ends_at, held_until: row.held_until,
    purpose: row.purpose, destination: row.destination, distance_km: row.distance_km,
    shown, mark: !started ? null : shown === 'approved' ? 'running' : shown === 'pending' ? 'late' : null,
    created_at: row.created_at,
  }
}

const readRow = (sql: SqlStorage, id: number) => sql.exec<Row>(`SELECT ${COLUMNS} FROM ${TABLES} WHERE b.id = ?`, id).toArray()[0]

// Lists

const SORT = { created: 'b.id', start: 'b.starts_at' }
const OWN_LIST: ListSpec = { search: "(c.name || ' ' || c.plate || ' ' || b.destination)", sort: SORT, defaultSort: '-created', facets: {}, tieBreaker: 'b.id' }

/** One tab of the caller's own bookings: `tab` is a shown status or `all`; without it, the waiting ones. */
export function listOwnBookings(sql: SqlStorage, userId: number, search: string, at = Date.now()): BookingPage {
  return bookingPage(sql, viewerOf(sql, userId), new URLSearchParams(search), OWN_LIST, iso(at), { where: 'b.user_id = ?', params: [userId] })
}

function bookingPage(sql: SqlStorage, viewer: Viewer, params: URLSearchParams, spec: ListSpec, now: string, scope: { where: string; params: SqlStorageValue[] }): BookingPage {
  const tab = params.get('tab') || 'pending'
  const chosen = isShown(tab) ? shownWhere(tab, now) : { where: '1', params: [] }
  const page = listPage<Row>(sql, TABLES, COLUMNS, spec, parseListQuery(params, spec), { where: `${scope.where} AND ${chosen.where}`, params: [...scope.params, ...chosen.params] })
  const count = (shown: 'pending' | 'approved') => {
    const { where, params } = shownWhere(shown, now)
    return sql.exec<{ total: number }>(`SELECT count(*) AS total FROM armada_bookings b WHERE ${scope.where} AND ${where}`, ...scope.params, ...params).one().total
  }
  return { items: page.items.map((row) => toBooking(row, viewer, now)), total: page.total, counts: { pending: count('pending'), approved: count('approved') } }
}

/** One booking with its history, for its booker and admins; anyone else gets the answer of a missing one. */
export function getBooking(sql: SqlStorage, userId: number, id: number, at = Date.now()): BookingDetail | Failure {
  const viewer = viewerOf(sql, userId), now = iso(at)
  const row = readRow(sql, id)
  if (!row || !(viewer.admin || row.user_id === userId)) return noBooking()
  const booking = toBooking(row, viewer, now), own = row.user_id === userId
  return { ...booking, own, history: historyOf(sql, row, viewer, now), actions: actionsFor(booking, { admin: viewer.admin, own }, now) }
}

function historyOf(sql: SqlStorage, row: Row, viewer: Viewer, now: string): LogLine[] {
  const lines: LogLine[] = sql.exec<{ action: LogAction; note: string | null; created_at: string; actor_id: number | null; username: string | null; display_name: string | null }>(
    'SELECT l.action, l.note, l.created_at, l.actor_id, u.username, u.display_name FROM armada_booking_logs l LEFT JOIN users u ON u.id = l.actor_id WHERE l.booking_id = ? ORDER BY l.id', row.id)
    .toArray().map((line) => ({ action: line.action, note: line.note, at: line.created_at, actor: line.actor_id === null ? null : nameOf({ id: line.actor_id, username: line.username!, display_name: line.display_name }, viewer) }))
  const shown = shownStatus(row, now)
  if (shown !== row.status) lines.push({ action: shown === 'expired' ? 'expired' : 'ended', actor: null, note: null, at: row.ends_at })
  return lines
}

// Taking a car

type Times = { start: number; end: number }

/** The times of a new booking, in the office's zone, with every condition of SPEC 6 that needs no car. */
function newTimes(sql: SqlStorage, input: { start: string; end: string }, now: number): Times | Failure {
  const zone = getSetting(sql, 'armada.timezone')
  const start = instantOf(input.start, zone), end = instantOf(input.end, zone)
  if (start === null) return invalid('Waktu mulai tidak valid.')
  if (end === null) return invalid('Waktu selesai tidak valid.')
  if (start < floorMinute(now)) return invalid('Waktu mulai sudah lewat.')
  return checkLength({ start, end }) ?? (start > now + 365 * DAY ? invalid('Pesanan paling jauh 1 tahun ke depan.') : { start, end })
}

function checkLength({ start, end }: Times): Failure | null {
  if (end <= start) return invalid('Waktu selesai harus setelah waktu mulai.')
  return end - start > MAX_DAYS * DAY ? invalid(`Pesanan paling lama ${MAX_DAYS} hari.`) : null
}

/** Why the car cannot be held for that time, or null when it can. `except` is the booking that asks. */
function carRefusal(sql: SqlStorage, carId: number, { start, end }: Times, except: number | null = null): Failure | null {
  if (!getCar(sql, carId)?.available) return conflict('Mobil ini sedang tidak tersedia. Pilih mobil lain.')
  return isTaken(sql, carId, start, end, except) ? conflict('Mobil ini sudah dipesan pada waktu itu. Pilih mobil atau waktu lain.') : null
}

/** The available cars nobody holds during that time. Only a help for the form: saving checks again. */
export function freeCars(sql: SqlStorage, input: { start: string; end: string }, now = Date.now()): { cars: Car[] } | Failure {
  const times = newTimes(sql, input, now)
  if (isFailure(times)) return times
  const held = heldDuring(times.start, times.end)
  return {
    cars: sql.exec<CarRow>(`SELECT ${CAR_COLUMNS} FROM armada_cars c WHERE c.available = 1 AND NOT EXISTS (SELECT 1 FROM armada_bookings b WHERE b.car_id = c.id AND ${held.where})
      ORDER BY c.name COLLATE NOCASE, c.id`, ...held.params).toArray().map(toCar),
  }
}

function addLog(sql: SqlStorage, bookingId: number, actorId: number | null, action: LogAction, note: string | null, now: number) {
  sql.exec('INSERT INTO armada_booking_logs (booking_id, actor_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)', bookingId, actorId, action, note, iso(now))
}

/** Saves a new booking, "Pesan Ulang" included. It waits for an admin and holds its car at once. */
export function createBooking(storage: DurableObjectStorage, userId: number, input: BookingInput, now = Date.now()): BookingDetail | Failure {
  const { sql } = storage
  return storage.transactionSync(() => {
    const booker = input.user_id ?? userId
    if (booker !== userId && !viewerOf(sql, userId).admin) return { error: 'Hanya admin yang bisa memesan untuk orang lain.', status: 403 }
    const times = newTimes(sql, input, now)
    if (isFailure(times)) return times
    if (!sql.exec('SELECT 1 FROM users WHERE id = ? AND active = 1', booker).toArray().length) return conflict('Akun pemesan tidak aktif.')
    const refusal = carRefusal(sql, input.car_id, times)
    if (refusal) return refusal
    const { id } = sql.exec<{ id: number }>(`INSERT INTO armada_bookings (user_id, car_id, starts_at, ends_at, held_until, purpose, destination, distance_km, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?) RETURNING id`,
      booker, input.car_id, iso(times.start), iso(times.end), iso(times.end), input.purpose, input.destination, input.distance_km, iso(now)).one()
    addLog(sql, id, userId, 'created', null, now)
    return getBooking(sql, userId, id, now)
  })
}

// Moving on

/** Runs `step` on a booking the caller may do `action` with now; `step` refuses, or writes. */
function act(storage: DurableObjectStorage, userId: number, id: number, action: Action, now: number, step: (row: Row, viewer: Viewer) => Failure | null): BookingDetail | Failure {
  const { sql } = storage
  return storage.transactionSync(() => {
    const viewer = viewerOf(sql, userId), row = readRow(sql, id), at = iso(now)
    if (!row || !(viewer.admin || row.user_id === userId)) return noBooking()
    if (!actionsFor(toBooking(row, viewer, at), { admin: viewer.admin, own: row.user_id === userId }, at).includes(action)) return conflict('Status pesanan sudah berubah. Muat ulang halaman ini.')
    return step(row, viewer) ?? getBooking(sql, userId, id, now)
  })
}

const setStatus = (sql: SqlStorage, id: number, status: Status) => { sql.exec('UPDATE armada_bookings SET status = ? WHERE id = ?', status, id) }

/** The booker needs no reason; an admin who cancels somebody else's booking does. The car is free at once. */
export function cancelBooking(storage: DurableObjectStorage, userId: number, id: number, note: string | null, now = Date.now()): BookingDetail | Failure {
  return act(storage, userId, id, 'cancel', now, (row) => {
    if (row.user_id !== userId && !note) return invalid('Alasan wajib diisi.')
    setStatus(storage.sql, id, 'cancelled')
    addLog(storage.sql, id, userId, 'cancelled', note, now)
    return null
  })
}
