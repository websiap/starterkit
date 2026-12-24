import type { Failure } from '@/features/common/contract'
import { plainObject, text } from '@/features/common/contract'
import { parseLeave } from '@/features/leave/contract'
import { BCRYPT, CLOCK, USERNAME, batchRows, isCoordinate, isInstant, isIsoDate, type ImportBatch, type ImportResult } from './contract'

// Runs inside the Db Durable Object. A deployed Worker has no route to it: only the scripts' temporary bridge reaches it (scripts/deliver.mjs).
// `bun run dev` adds one for admins (routes/api/admin/import.ts), which the build turns off.
// Every batch is idempotent: rows that already exist are skipped, so an interrupted import can simply be run again.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = Record<string, unknown>

const PROBLEMS_MAX = 20
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"

class Tally {
  created = 0
  skipped = 0
  problems: string[] = []
  bad(message: string) { this.skipped++; if (this.problems.length < PROBLEMS_MAX) this.problems.push(message) }
  result(kind: ImportBatch['kind']): ImportResult { return { kind, created: this.created, skipped: this.skipped, problems: this.problems } }
}

const coordinate = (value: unknown, limit: number) => value === null || value === undefined ? null : isCoordinate(value, limit) ? value : undefined
const minutes = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100_000 ? value : null
const idOf = (sql: SqlStorage, query: string, ...params: SqlStorageValue[]) => sql.exec<{ id: number }>(query, ...params).toArray()[0]?.id ?? null
const userId = (sql: SqlStorage, username: unknown) => typeof username === 'string' ? idOf(sql, 'SELECT id FROM users WHERE username = ?', username) : null

function master(sql: SqlStorage, batch: Row): ImportResult | Failure {
  const shifts = batchRows(batch, 'shifts'); const locations = batchRows(batch, 'locations'); const holidays = batchRows(batch, 'holidays')
  if (!shifts || !locations || !holidays) return invalid
  const tally = new Tally()
  for (const row of shifts) {
    const name = text(row.name, 100, true)
    if (!name || typeof row.start_time !== 'string' || typeof row.end_time !== 'string' || !CLOCK.test(row.start_time) || !CLOCK.test(row.end_time)) { tally.bad(`Shift tidak valid: ${JSON.stringify(row.name)}`); continue }
    if (idOf(sql, 'SELECT id FROM shifts WHERE name = ?', name) !== null) { tally.skipped++; continue }
    sql.exec('INSERT INTO shifts (name, start_time, end_time) VALUES (?, ?, ?)', name, row.start_time, row.end_time); tally.created++
  }
  for (const row of locations) {
    const name = text(row.name, 255, true)
    const radius = row.radius_m
    if (!name || !isCoordinate(row.latitude, 90) || !isCoordinate(row.longitude, 180) || typeof radius !== 'number' || !Number.isInteger(radius) || radius < 10 || radius > 5000) { tally.bad(`Lokasi tidak valid: ${JSON.stringify(row.name)}`); continue }
    if (idOf(sql, 'SELECT id FROM locations WHERE name = ?', name) !== null) { tally.skipped++; continue }
    sql.exec('INSERT INTO locations (name, latitude, longitude, radius_m) VALUES (?, ?, ?, ?)', name, row.latitude, row.longitude, radius); tally.created++
  }
  for (const row of holidays) {
    const name = text(row.name, 100, true)
    if (!name || !isIsoDate(row.date)) { tally.bad(`Hari libur tidak valid: ${JSON.stringify(row.date)}`); continue }
    if (sql.exec('INSERT INTO holidays (date, name) VALUES (?, ?) ON CONFLICT(date) DO NOTHING RETURNING date', row.date, name).toArray().length) tally.created++
    else tally.skipped++
  }
  return tally.result('master')
}

function users(sql: SqlStorage, batch: Row): ImportResult | Failure {
  const rows = batchRows(batch, 'users')
  if (!rows) return invalid
  const tally = new Tally()
  for (const row of rows) {
    const { username, password_hash: hash, role } = row
    const name = text(row.name, 255, true); const position = text(row.position ?? '', 100)
    const active = row.active === true
    const phone = text(row.phone ?? '', 20); const joinedOn = row.joined_on ?? null
    // A former employee has no password at all: the stored value can never match a login, and the account is inactive anyway.
    const storedHash = hash === null && !active ? '!' : typeof hash === 'string' && BCRYPT.test(hash) ? hash : null
    if (typeof username !== 'string' || !USERNAME.test(username) || storedHash === null || typeof row.active !== 'boolean' || (role !== 'admin' && role !== 'member') || (role === 'admin' && !active) || !name || position === null || phone === null || (joinedOn !== null && !isIsoDate(joinedOn))) { tally.bad(`Pengguna tidak valid: ${JSON.stringify(username)}`); continue }
    if (userId(sql, username) !== null) { tally.skipped++; continue }
    const locations = Array.isArray(row.locations) ? row.locations.filter((value): value is string => typeof value === 'string') : []
    // An account must not be left without its profile, so a missing shift or location is only a note: it is assigned in /admin/employees.
    const shiftId = role === 'member' && typeof row.shift === 'string' ? idOf(sql, 'SELECT id FROM shifts WHERE name = ?', row.shift) : null
    const locationIds = role === 'member' ? locations.map((location) => idOf(sql, 'SELECT id FROM locations WHERE name = ?', location)).filter((id): id is number => id !== null) : []
    if (role === 'member' && (typeof row.shift === 'string' && shiftId === null)) tally.problems.length < PROBLEMS_MAX && tally.problems.push(`${username}: shift "${row.shift}" tidak ditemukan`)
    if (role === 'member' && locationIds.length !== locations.length) tally.problems.length < PROBLEMS_MAX && tally.problems.push(`${username}: ada lokasi yang tidak ditemukan`)
    const id = sql.exec<{ id: number }>(`INSERT INTO users (username, password_hash, role, must_change_password, active, created_at) VALUES (?, ?, ?, ?, ?, ${NOW}) RETURNING id`, username, storedHash, role, active ? 1 : 0, active ? 1 : 0).one().id
    if (role === 'member') {
      const employee = sql.exec<{ id: number }>('INSERT INTO employees (user_id, name, position, shift_id, phone, joined_on) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', id, name, position, shiftId, phone, joinedOn).one().id
      for (const locationId of new Set(locationIds)) sql.exec('INSERT INTO employee_locations (employee_id, location_id) VALUES (?, ?)', employee, locationId)
    }
    tally.created++
  }
  return tally.result('users')
}

function attendance(sql: SqlStorage, batch: Row): ImportResult | Failure {
  const rows = batchRows(batch, 'rows')
  if (!rows) return invalid
  const tally = new Tally()
  for (const row of rows) {
    const id = userId(sql, row.username)
    const inLat = coordinate(row.check_in_lat, 90); const inLng = coordinate(row.check_in_lng, 180)
    const outLat = coordinate(row.check_out_lat, 90); const outLng = coordinate(row.check_out_lng, 180)
    const lateMin = minutes(row.late_min); const earlyMin = minutes(row.early_min); const overtimeMin = minutes(row.overtime_min)
    const outAt = row.check_out_at ?? null
    const label = `${String(row.username)} ${String(row.date)}`
    if (id === null) { tally.bad(`${label}: pengguna belum diimpor`); continue }
    if (!isIsoDate(row.date) || !isInstant(row.check_in_at) || (outAt !== null && (!isInstant(outAt) || outAt <= row.check_in_at))) { tally.bad(`${label}: tanggal atau waktu tidak valid`); continue }
    if (inLat === undefined || inLng === undefined || outLat === undefined || outLng === undefined || lateMin === null || earlyMin === null || overtimeMin === null || typeof row.late !== 'boolean') { tally.bad(`${label}: koordinat atau menit tidak valid`); continue }
    const hours = [row.shift_start ?? null, row.shift_end ?? null]
    if (!hours.every((time) => time === null) && !hours.every((time) => typeof time === 'string' && CLOCK.test(time))) { tally.bad(`${label}: jam shift tidak valid`); continue }
    const locationId = typeof row.location === 'string' ? idOf(sql, 'SELECT id FROM locations WHERE name = ?', row.location) : null
    const inserted = sql.exec(`INSERT INTO attendance (user_id, date, location_id, check_in_at, check_in_lat, check_in_lng, late, late_min, early_min, overtime_min, check_out_at, check_out_lat, check_out_lng, shift_start, shift_end)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, date) DO NOTHING RETURNING id`,
      id, row.date, locationId, row.check_in_at, inLat, inLng, row.late ? 1 : 0, lateMin, earlyMin, overtimeMin, outAt, outAt === null ? null : outLat, outAt === null ? null : outLng, hours[0] as string | null, hours[1] as string | null).toArray()
    if (inserted.length) tally.created++; else tally.skipped++
  }
  return tally.result('attendance')
}

function overtime(sql: SqlStorage, batch: Row): ImportResult | Failure {
  const rows = batchRows(batch, 'rows')
  if (!rows) return invalid
  const tally = new Tally()
  for (const row of rows) {
    const id = userId(sql, row.username)
    const instruction = text(row.instruction ?? '', 500); const detail = text(row.detail ?? '', 500)
    const startAt = row.start_at ?? null; const endAt = row.end_at ?? null
    const lat = [coordinate(row.start_lat, 90), coordinate(row.end_lat, 90)]; const lng = [coordinate(row.start_lng, 180), coordinate(row.end_lng, 180)]
    const label = `${String(row.username)} ${String(row.date)}`
    if (id === null) { tally.bad(`${label}: pengguna belum diimpor`); continue }
    if (!isIsoDate(row.date) || instruction === null || detail === null || (startAt !== null && !isInstant(startAt)) || (endAt !== null && !isInstant(endAt)) || (startAt === null && endAt === null)) { tally.bad(`${label}: data lembur tidak valid`); continue }
    if (lat.includes(undefined) || lng.includes(undefined)) { tally.bad(`${label}: koordinat tidak valid`); continue }
    const inserted = sql.exec(`INSERT INTO incidental_work (user_id, date, instruction, detail, start_at, start_lat, start_lng, end_at, end_lat, end_lng)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, date) DO NOTHING RETURNING id`, id, row.date, instruction, detail, startAt, lat[0] ?? null, lng[0] ?? null, endAt, lat[1] ?? null, lng[1] ?? null).toArray()
    if (inserted.length) tally.created++; else tally.skipped++
  }
  return tally.result('overtime')
}

function leave(sql: SqlStorage, batch: Row): ImportResult | Failure {
  const rows = batchRows(batch, 'rows')
  if (!rows) return invalid
  const tally = new Tally()
  for (const row of rows) {
    const id = userId(sql, row.username)
    const input = parseLeave(row)
    const { status, created_at: createdAt } = row; const decidedAt = row.decided_at ?? null
    const label = `${String(row.username)} ${String(row.start_date)}`
    if (id === null) { tally.bad(`${label}: pengguna belum diimpor`); continue }
    // Decided exactly when it is no longer pending.
    if (!input || (status !== 'pending' && status !== 'approved' && status !== 'rejected') || !isInstant(createdAt) || (status === 'pending') !== (decidedAt === null) || (decidedAt !== null && !isInstant(decidedAt))) { tally.bad(`${label}: data izin tidak valid`); continue }
    // Like createLeave: no two open or approved requests may overlap. The same request again is a repeated import.
    const clash = sql.exec(`SELECT 1 FROM leave_requests WHERE user_id = ? AND start_date <= ? AND end_date >= ? AND ((start_date = ? AND end_date = ? AND type = ?) OR (status <> 'rejected' AND ? <> 'rejected')) LIMIT 1`,
      id, input.end_date, input.start_date, input.start_date, input.end_date, input.type, status).toArray()
    if (clash.length) { tally.skipped++; continue }
    sql.exec('INSERT INTO leave_requests (user_id, type, start_date, end_date, reason, status, created_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, input.type, input.start_date, input.end_date, input.reason, status, createdAt, decidedAt)
    tally.created++
  }
  return tally.result('leave')
}

const invalid: Failure = { error: 'Batch impor tidak valid.', status: 400 }

/** Applies one batch inside a transaction. A batch the shape of which is wrong is refused whole; a bad row is skipped and reported. */
export function importBatch(storage: Storage, value: unknown): ImportResult | Failure {
  const batch = plainObject(value)
  const handler = batch && { master, users, attendance, overtime, leave }[String(batch.kind) as ImportBatch['kind']]
  if (!batch || !handler) return invalid
  return storage.transactionSync(() => handler(storage.sql, batch))
}
