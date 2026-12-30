// Bookings: who sees them, how they start, and how they move on (docs/armada/SPEC.md 5 to 8). Runs only inside the
// Durable Object. Every write checks and saves in one `transactionSync` without an `await`, and reads "now" once.
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { CAR_COLUMNS, getCar, toCar, type CarRow } from './cars'
import { conflict, invalid, isFailure, missing, purposeLabel, type Booking, type BookingChange, type BookingDetail, type BookingInput, type BookingPage, type Car, type Failure, type LogAction, type LogLine } from './contract'
import { tellAdmins, tellPerson } from './notifications'
import { heldDuring, isTaken, MAX_DAYS } from './overlap'
import { isActive, nameOf, viewerOf, type Viewer } from './people'
import { numberSearch } from './phone'
import { actionsFor, isShown, shownStatus, shownWhere, type Action, type Status } from './status'
import { DAY, floorMinute, instantOf, iso, rangeText } from './time'

type Row = {
  id: number; user_id: number; car_id: number; starts_at: string; ends_at: string; held_until: string
  purpose: Booking['purpose']; destination: string; distance_km: number | null; status: Status; created_at: string
  username: string; display_name: string | null; car_name: string; car_plate: string; car_available: number
}
const TABLES = 'armada_bookings b JOIN users u ON u.id = b.user_id JOIN armada_cars c ON c.id = b.car_id'
const COLUMNS = `b.id, b.user_id, b.car_id, b.starts_at, b.ends_at, b.held_until, b.purpose, b.destination, b.distance_km, b.status, b.created_at,
  u.username, u.display_name, c.name AS car_name, c.plate AS car_plate, c.available AS car_available`

const noBooking = () => missing('Pesanan tidak ditemukan.')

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

/** Every booking, for admins. The queue shows the earliest start first; the other tabs the newest booking. */
export function listAllBookings(sql: SqlStorage, userId: number, search: string, at = Date.now()): BookingPage {
  const params = new URLSearchParams(search)
  const cars = sql.exec<{ id: number }>('SELECT id FROM armada_cars').toArray()
  const spec: ListSpec = {
    search: "(u.display_name || ' ' || u.username || ' ' || c.name || ' ' || c.plate || ' ' || replace(c.plate, ' ', ''))",
    sort: SORT, defaultSort: (params.get('tab') || 'pending') === 'pending' ? 'start' : '-created', tieBreaker: 'b.id',
    facets: {
      car: { column: 'b.car_id', values: Object.fromEntries(cars.map(({ id }) => [String(id), id])) },
      purpose: { column: 'b.purpose', values: { dinas: 'dinas', pribadi: 'pribadi' } },
    },
  }
  const typed = (params.get('q') ?? '').trim(), digits = numberSearch(typed)
  let match = EVERY
  if (digits !== typed) {
    // Typed as a phone number (0812…, +62 812-…), which may still be part of a car's name or plate ("Mobil 02").
    params.delete('q')
    match = { where: `(instr(${spec.search}, ?) > 0 OR instr(u.username, ?) > 0)`, params: [typed, digits] }
  }
  return bookingPage(sql, viewerOf(sql, userId), params, spec, iso(at), EVERY, match)
}

/** The caller's running and next bookings, for the home page. */
export function ownOpenBookings(sql: SqlStorage, userId: number, at: number): Booking[] {
  const now = iso(at)
  return sql.exec<Row>(`SELECT ${COLUMNS} FROM ${TABLES} WHERE b.user_id = ? AND b.status IN ('pending', 'approved') AND b.ends_at > ? ORDER BY b.starts_at, b.id LIMIT 5`, userId, now)
    .toArray().map((row) => toBooking(row, viewerOf(sql, userId), now))
}

export function waitingCount(sql: SqlStorage, at: number): number {
  const { where, params } = shownWhere('pending', iso(at))
  return sql.exec<{ total: number }>(`SELECT count(*) AS total FROM armada_bookings b WHERE ${where}`, ...params).one().total
}

/** A car's bookings that have not ended, for the admin who is about to switch it off (SPEC 8). */
export function openBookings(sql: SqlStorage, userId: number, carId: number, at = Date.now()): Booking[] {
  const now = iso(at)
  return sql.exec<Row>(`SELECT ${COLUMNS} FROM ${TABLES} WHERE b.car_id = ? AND b.status IN ('pending', 'approved') AND b.ends_at > ? ORDER BY b.starts_at, b.id`, carId, now)
    .toArray().map((row) => toBooking(row, viewerOf(sql, userId), now))
}

type Where = { where: string; params: SqlStorageValue[] }
const EVERY: Where = { where: '1', params: [] }

/** `scope` also limits the tabs' counts; `match`, a search, only the list. */
function bookingPage(sql: SqlStorage, viewer: Viewer, params: URLSearchParams, spec: ListSpec, now: string, scope: Where, match = EVERY): BookingPage {
  const tab = params.get('tab') || 'pending'
  const chosen = isShown(tab) ? shownWhere(tab, now) : EVERY
  const page = listPage<Row>(sql, TABLES, COLUMNS, spec, parseListQuery(params, spec), { where: `${scope.where} AND ${chosen.where} AND ${match.where}`, params: [...scope.params, ...chosen.params, ...match.params] })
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

/** What was typed on the office's clock, as instants. */
function parseTimes(sql: SqlStorage, input: { start: string; end: string }): Times | Failure {
  const zone = getSetting(sql, 'armada.timezone')
  const start = instantOf(input.start, zone), end = instantOf(input.end, zone)
  if (start === null) return invalid('Waktu mulai tidak valid.')
  return end === null ? invalid('Waktu selesai tidak valid.') : { start, end }
}

/** The times of a new booking, with every condition of SPEC 6 that needs no car. */
function newTimes(sql: SqlStorage, input: { start: string; end: string }, now: number): Times | Failure {
  const times = parseTimes(sql, input)
  return isFailure(times) ? times : checkNew(times, now) ?? times
}

function checkNew(times: Times, now: number): Failure | null {
  if (times.start < floorMinute(now)) return invalid('Waktu mulai sudah lewat.')
  return checkLength(times) ?? (times.start > now + 365 * DAY ? invalid('Pesanan paling jauh 1 tahun ke depan.') : null)
}

function checkLength({ start, end }: Times): Failure | null {
  if (end <= start) return invalid('Waktu selesai harus setelah waktu mulai.')
  return end - start > MAX_DAYS * DAY ? invalid(`Pesanan paling lama ${MAX_DAYS} hari.`) : null
}

/** Why the car cannot be held for that time, or null when it can. `except` is the booking that asks; `keeps` when it has this car already and may keep it though it is unavailable now. */
function carRefusal(sql: SqlStorage, carId: number, { start, end }: Times, except: number | null = null, keeps = false): Failure | null {
  if (!keeps && !getCar(sql, carId)?.available) return conflict('Mobil ini sedang tidak tersedia. Pilih mobil lain.')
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
    if (!isActive(sql, booker)) return conflict('Akun pemesan tidak aktif.')
    const refusal = carRefusal(sql, input.car_id, times)
    if (refusal) return refusal
    const { id } = sql.exec<{ id: number }>(`INSERT INTO armada_bookings (user_id, car_id, starts_at, ends_at, held_until, purpose, destination, distance_km, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?) RETURNING id`,
      booker, input.car_id, iso(times.start), iso(times.end), iso(times.end), input.purpose, input.destination, input.distance_km, iso(now)).one()
    addLog(sql, id, userId, 'created', null, now)
    tellAdmins(sql, { kind: 'waiting', bookingId: id, actorId: userId, now })
    // An admin who booked for another admin: that one is told both that it waits and that it is theirs.
    if (booker !== userId) tellPerson(sql, booker, { kind: 'booked', bookingId: id, actorId: userId, now })
    return getBooking(sql, userId, id, now)
  })
}

// Moving on

/** Runs `step` on a booking the caller may do `action` with now; `step` refuses, or writes. `why` may name the reason when the action is not allowed. */
function act(storage: DurableObjectStorage, userId: number, id: number, action: Action, now: number, step: (row: Row) => Failure | null, why?: (row: Row) => Failure | null): BookingDetail | Failure {
  const { sql } = storage
  return storage.transactionSync(() => {
    const viewer = viewerOf(sql, userId), row = readRow(sql, id), at = iso(now)
    if (!row || !(viewer.admin || row.user_id === userId)) return noBooking()
    if (!actionsFor(toBooking(row, viewer, at), { admin: viewer.admin, own: row.user_id === userId }, at).includes(action)) return why?.(row) ?? conflict('Status pesanan sudah berubah. Muat ulang halaman ini.')
    return step(row) ?? getBooking(sql, userId, id, now)
  })
}

const setStatus = (sql: SqlStorage, id: number, status: Status) => { sql.exec('UPDATE armada_bookings SET status = ? WHERE id = ?', status, id) }

/** The booker needs no reason; an admin who cancels somebody else's booking does. The car is free at once. */
export function cancelBooking(storage: DurableObjectStorage, userId: number, id: number, note: string | null, now = Date.now()): BookingDetail | Failure {
  return act(storage, userId, id, 'cancel', now, (row) => {
    if (row.user_id !== userId && !note) return NO_REASON()
    setStatus(storage.sql, id, 'cancelled')
    addLog(storage.sql, id, userId, 'cancelled', note, now)
    if (row.user_id !== userId) tellPerson(storage.sql, row.user_id, { kind: 'cancelled', bookingId: id, actorId: userId, now })
    else if (row.status === 'approved') tellAdmins(storage.sql, { kind: 'withdrawn', bookingId: id, actorId: userId, now })
    return null
  })
}

const setHold = (sql: SqlStorage, id: number, until: number) => { sql.exec('UPDATE armada_bookings SET held_until = ? WHERE id = ?', iso(until), id) }
const NO_REASON = () => invalid('Alasan wajib diisi.')
const timesOf = (row: Row): Times => ({ start: Date.parse(row.starts_at), end: Date.parse(row.ends_at) })

/** Also after the start, until the end: trips at short notice often begin before the admin looks. */
export function approveBooking(storage: DurableObjectStorage, userId: number, id: number, note: string | null, now = Date.now()): BookingDetail | Failure {
  return act(storage, userId, id, 'approve', now, (row) => {
    // It held the car all along, so a collision cannot exist; the check stays as a guard.
    const refusal = carRefusal(storage.sql, row.car_id, timesOf(row), id)
    if (refusal) return refusal
    setStatus(storage.sql, id, 'approved')
    addLog(storage.sql, id, userId, 'approved', note, now)
    tellPerson(storage.sql, row.user_id, { kind: 'approved', bookingId: id, actorId: userId, now })
    return null
  })
}

export function rejectBooking(storage: DurableObjectStorage, userId: number, id: number, note: string | null, now = Date.now()): BookingDetail | Failure {
  return act(storage, userId, id, 'reject', now, (row) => {
    if (!note) return NO_REASON()
    setStatus(storage.sql, id, 'rejected')
    addLog(storage.sql, id, userId, 'rejected', note, now)
    tellPerson(storage.sql, row.user_id, { kind: 'rejected', bookingId: id, actorId: userId, now })
    return null
  })
}

/** A rejected or cancelled booking waits again, and holds its car again, under every condition of a new one. */
export function reopenBooking(storage: DurableObjectStorage, userId: number, id: number, note: string | null, now = Date.now()): BookingDetail | Failure {
  const ended = (row: Row) => row.status === 'rejected' || row.status === 'cancelled' ? conflict('Waktu mulai sudah lewat. Gunakan Pesan Ulang.') : null
  return act(storage, userId, id, 'reopen', now, (row) => {
    const { sql } = storage
    if (!isActive(sql, row.user_id)) return conflict('Akun pemesan tidak aktif.')
    const refusal = carRefusal(sql, row.car_id, timesOf(row), id)
    if (refusal) return refusal
    setStatus(sql, id, 'pending')
    addLog(sql, id, userId, 'reopened', note, now)
    tellPerson(sql, row.user_id, { kind: 'reopened', bookingId: id, actorId: userId, now })
    return null
  }, ended)
}

/** Ends a booking under way at the current minute; the rest of its time is free at once. */
export function finishBooking(storage: DurableObjectStorage, userId: number, id: number, note: string | null, now = Date.now()): BookingDetail | Failure {
  const early = (row: Row) => row.status === 'approved' && row.starts_at > iso(now) ? conflict('Pesanan belum dimulai. Gunakan Batalkan.') : null
  return act(storage, userId, id, 'finish', now, (row) => {
    setStatus(storage.sql, id, 'finished')
    setHold(storage.sql, id, floorMinute(now))
    addLog(storage.sql, id, userId, 'finished', note, now)
    tellPerson(storage.sql, row.user_id, { kind: 'finished', bookingId: id, actorId: userId, now })
    return null
  }, early)
}

/** An admin moves a booking to another car or time, or corrects its details. It keeps its status. */
export function changeBooking(storage: DurableObjectStorage, userId: number, id: number, input: BookingChange, now = Date.now()): BookingDetail | Failure {
  return act(storage, userId, id, 'change', now, (row) => {
    const { sql } = storage, zone = getSetting(sql, 'armada.timezone'), old = timesOf(row)
    const times = parseTimes(sql, input)
    if (isFailure(times)) return times
    const sameStart = times.start === old.start, sameCar = input.car_id === row.car_id
    if (row.status === 'approved' && old.start <= now && !(sameStart && sameCar)) return conflict('Pesanan sudah dimulai. Hanya waktu selesai dan rincian yang bisa diubah.')
    // A start left as it was may lie in the past, but the end may not.
    const wrong = sameStart ? checkLength(times) : checkNew(times, now)
    if (wrong) return wrong
    if (times.end <= now) return invalid('Waktu selesai sudah lewat.')
    const refusal = carRefusal(sql, input.car_id, times, id, sameCar)
    if (refusal) return refusal

    const note = [
      !sameCar && `Mobil: ${row.car_name} → ${getCar(sql, input.car_id)!.name}`,
      (!sameStart || times.end !== old.end) && `Waktu: ${rangeText(old.start, old.end, zone)} → ${rangeText(times.start, times.end, zone)}`,
      input.purpose !== row.purpose && `Keperluan: ${purposeLabel(input.purpose)}`,
      input.destination !== row.destination && 'Tujuan diubah',
      input.distance_km !== row.distance_km && 'Perkiraan jarak diubah',
    ].filter(Boolean).join('\n')
    if (!note) return null
    sql.exec('UPDATE armada_bookings SET car_id = ?, starts_at = ?, ends_at = ?, held_until = ?, purpose = ?, destination = ?, distance_km = ? WHERE id = ?',
      input.car_id, iso(times.start), iso(times.end), iso(times.end), input.purpose, input.destination, input.distance_km, id)
    addLog(sql, id, userId, 'changed', note, now)
    tellPerson(sql, row.user_id, { kind: 'changed', bookingId: id, actorId: userId, now })
    return null
  })
}

/**
 * Cancels what switched-off accounts still hold and have not begun (SPEC 8). It looks only at inactive bookers, so
 * running it again changes nothing. A booking under way stays: the car is out.
 */
export function dropInactive(storage: DurableObjectStorage, at = Date.now()) {
  const { sql } = storage, now = iso(at)
  storage.transactionSync(() => {
    const rows = sql.exec<{ id: number }>(`SELECT b.id FROM armada_bookings b JOIN users u ON u.id = b.user_id
      WHERE b.status IN ('pending', 'approved') AND b.ends_at > ? AND u.active = 0 AND (b.status = 'pending' OR b.starts_at > ?)`, now, now).toArray()
    for (const { id } of rows) {
      setStatus(sql, id, 'cancelled')
      addLog(sql, id, null, 'cancelled', 'Akun pemesan dinonaktifkan.', at)
    }
  })
}
