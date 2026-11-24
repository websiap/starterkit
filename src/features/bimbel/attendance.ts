import { getSetting } from '@/features/settings/read'
import { actorOf, allow, branchOf, scopeBranch, type Actor } from './access'
import { teachesAt } from './assignment'
import { writeAudit } from './audit'
import { accepts } from './token'
import {
  clock, conflict, invalid, isError, notFound, parseId, parseManualAttendance, asRecord,
  type AttendanceStatus, type BimbelError, type DayRecord, type ManualAttendanceInput, type MonthRow, type MyAttendance, type ScanResult, type TodayRow, type TodaySummary, type WeekSummary,
} from './contract'
import { addDays, localDate, localMinutes, weekdayOf, zonedInstant } from './time'

// Teacher attendance (SPEC 8.2, 8.3): scanning the branch's rotating QR, manual entries by branch admins, summaries.

type Row = { id: number; teacher_id: number; branch_id: number; date: string; check_in_at: string | null; check_out_at: string | null; status: AttendanceStatus; note: string; method: 'qr' | 'manual' }

const zone = (sql: SqlStorage) => getSetting(sql, 'bimbel.timezone')
const timeOf = (sql: SqlStorage, iso: string | null) => iso ? clock(localMinutes(zone(sql), new Date(iso))) : null

function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

// ---------- Scanning ----------

/** `{ branchId, token | code }`. Check-in, check-out, or a message why not. Teachers only. */
export async function scan(sql: SqlStorage, userId: number, value: unknown): Promise<ScanResult | BimbelError> {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'guru')
  if (denied) return denied
  const input = asRecord(value)
  const branchId = parseId(input?.branchId)
  if (branchId === null || (typeof input?.token !== 'string' && typeof input?.code !== 'string')) return invalid('Pindai QR di layar cabang atau ketik kode 6 angkanya.')
  const branch = branchOf(sql, branchId)
  if (!branch) return notFound('Cabang')
  if (branch.active !== 1) return conflict(`Cabang ${branch.name} sudah dinonaktifkan.`)
  if (!teachesAt(sql, actor.teacherId!, branchId)) return { error: `Anda tidak terdaftar mengajar di ${branch.name}.`, status: 403 }
  const secret = sql.exec<{ qr_secret: string }>('SELECT qr_secret FROM bimbel_branches WHERE id = ?', branchId).one().qr_secret
  const valid = await accepts(secret, branchId, getSetting(sql, 'bimbel.qrWindowSeconds'), Date.now(), { token: input.token, code: input.code })
  const expired = invalid('Kode QR tidak valid atau sudah kedaluwarsa. Pindai ulang layar cabang.')
  if (!valid) return expired
  // Everything below is synchronous: no await between the checks and the write that depends on them.
  if (sql.exec<{ qr_secret: string }>('SELECT qr_secret FROM bimbel_branches WHERE id = ?', branchId).one().qr_secret !== secret) return expired
  const now = new Date()
  const date = localDate(zone(sql), now)
  const row = sql.exec<Row>('SELECT * FROM bimbel_attendance WHERE teacher_id = ? AND date = ?', actor.teacherId, date).toArray()[0]
  if (row && row.status !== 'hadir') return conflict(`Hari ini tercatat ${row.status}. Hubungi admin cabang.`)
  if (!row || !row.check_in_at) {
    if (row) sql.exec("UPDATE bimbel_attendance SET check_in_at = ?, method = 'qr', branch_id = ?, recorded_by = ? WHERE id = ?", now.toISOString(), branchId, userId, row.id)
    else sql.exec("INSERT INTO bimbel_attendance (teacher_id, branch_id, date, check_in_at, status, method, recorded_by) VALUES (?, ?, ?, ?, 'hadir', 'qr', ?)", actor.teacherId, branchId, date, now.toISOString(), userId)
    const time = timeOf(sql, now.toISOString())!
    return { action: 'check_in', branchName: branch.name, time, checkIn: time, checkOut: null }
  }
  const checkIn = timeOf(sql, row.check_in_at)!
  if (!row.check_out_at) {
    if (now.getTime() - new Date(row.check_in_at).getTime() < 60_000) return conflict(`Anda baru saja absen datang pukul ${checkIn}. Absen pulang setelah selesai mengajar.`)
    sql.exec('UPDATE bimbel_attendance SET check_out_at = ? WHERE id = ?', now.toISOString(), row.id)
    return { action: 'check_out', branchName: branch.name, time: timeOf(sql, now.toISOString())!, checkIn, checkOut: timeOf(sql, now.toISOString())! }
  }
  return conflict(`Absensi hari ini sudah lengkap (datang ${checkIn}, pulang ${timeOf(sql, row.check_out_at)}).`)
}

// ---------- Manual entry ----------

/** A branch admin records or corrects a day of a teacher of the branch. */
export function saveAttendance(sql: SqlStorage, userId: number, branchId: number | null, teacherId: number, value: unknown): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const branch = scope.branch!
  const teacher = sql.exec<{ name: string; active: number }>('SELECT name, active FROM bimbel_teachers WHERE id = ?', teacherId).toArray()[0]
  if (!teacher || !teachesAt(sql, teacherId, branch.id)) return notFound('Guru')
  const input: ManualAttendanceInput | BimbelError = parseManualAttendance(value)
  if (isError(input)) return input
  const tz = zone(sql)
  if (input.date > localDate(tz)) return invalid('Tanggal tidak boleh di masa depan.', { date: 'Tanggal tidak boleh di masa depan.' })
  const at = (hhmm: string | null) => hhmm ? new Date(zonedInstant(tz, input.date, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)))).toISOString() : null
  sql.exec(`INSERT INTO bimbel_attendance (teacher_id, branch_id, date, check_in_at, check_out_at, status, note, method, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?)
    ON CONFLICT(teacher_id, date) DO UPDATE SET branch_id = excluded.branch_id, check_in_at = excluded.check_in_at, check_out_at = excluded.check_out_at, status = excluded.status,
      note = excluded.note, method = 'manual', recorded_by = excluded.recorded_by`,
    teacherId, branch.id, input.date, at(input.checkIn), at(input.checkOut), input.status, input.note, userId)
  writeAudit(sql, actor, { action: 'Absensi dicatat', branchId: branch.id, detail: { teacher: teacher.name, date: input.date, status: input.status, checkIn: input.checkIn, checkOut: input.checkOut } })
  return { ok: true }
}

// ---------- Summaries ----------

/** Teachers expected at a branch on a weekday: those with a session there; when none, every active teacher of the branch (`scheduled` is then true for all). */
export function scheduledTeachers(sql: SqlStorage, branchId: number, weekday: number): { id: number; name: string; scheduled: boolean }[] {
  const planned = sql.exec<{ id: number; name: string }>(`SELECT DISTINCT t.id, t.name FROM bimbel_sessions x JOIN bimbel_teachers t ON t.id = x.teacher_id AND t.active = 1
    WHERE x.branch_id = ? AND x.weekday = ? ORDER BY t.name COLLATE NOCASE`, branchId, weekday).toArray()
  if (planned.length) return planned.map(row => ({ ...row, scheduled: true }))
  return sql.exec<{ id: number; name: string }>(`SELECT t.id, t.name FROM bimbel_teachers t JOIN bimbel_teacher_branches tb ON tb.teacher_id = t.id AND tb.branch_id = ?
    WHERE t.active = 1 ORDER BY t.name COLLATE NOCASE`, branchId).toArray().map(row => ({ ...row, scheduled: true }))
}

/** What the kiosk shows: expected teachers today, how many arrived and how many left (at this branch). */
export function branchCounts(sql: SqlStorage, branchId: number) {
  const tz = zone(sql)
  const date = localDate(tz)
  const scheduled = scheduledTeachers(sql, branchId, weekdayOf(date)).length
  const row = sql.exec<{ arrived: number; left: number }>(`SELECT count(check_in_at) AS arrived, count(check_out_at) AS left FROM bimbel_attendance WHERE branch_id = ? AND date = ?`, branchId, date).one()
  return { scheduled, arrived: row.arrived, left: row.left, date }
}

export function todaySummary(sql: SqlStorage, userId: number, branchId: number | null): TodaySummary | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const branch = scope.branch!
  const tz = zone(sql)
  const now = new Date()
  const date = localDate(tz, now)
  const minute = localMinutes(tz, now)
  const expected = scheduledTeachers(sql, branch.id, weekdayOf(date))
  const records = sql.exec<Row & { name: string }>(`SELECT a.*, t.name FROM bimbel_attendance a JOIN bimbel_teachers t ON t.id = a.teacher_id WHERE a.date = ? AND a.branch_id = ?`, date, branch.id).toArray()
  const byTeacher = new Map(records.map(row => [row.teacher_id, row]))
  const people = new Map(expected.map(row => [row.id, { name: row.name, scheduled: row.scheduled }]))
  for (const row of records) if (!people.has(row.teacher_id)) people.set(row.teacher_id, { name: row.name, scheduled: false })
  const sessions = sql.exec<{ teacher_id: number }>('SELECT teacher_id FROM bimbel_sessions WHERE branch_id = ? AND weekday = ? AND start_min <= ? AND end_min > ?', branch.id, weekdayOf(date), minute, minute).toArray()
  const teachingNow = new Set(sessions.map(row => row.teacher_id))
  const rows: TodayRow[] = [...people.entries()].map(([teacherId, person]) => {
    const record = byTeacher.get(teacherId)
    return {
      teacherId, name: person.name, scheduled: person.scheduled, status: (record ? record.status : 'belum') as TodayRow['status'], checkIn: timeOf(sql, record?.check_in_at ?? null), checkOut: timeOf(sql, record?.check_out_at ?? null),
      teachingNow: !!record && record.status === 'hadir' && !!record.check_in_at && !record.check_out_at && teachingNow.has(teacherId), note: record?.note ?? '',
    }
  }).sort((a, b) => a.name.localeCompare(b.name))
  const count = (predicate: (row: TodayRow) => boolean) => rows.filter(predicate).length
  return {
    date, rows,
    counts: {
      scheduled: expected.length, arrived: count(row => row.checkIn !== null), left: count(row => row.checkOut !== null), teachingNow: count(row => row.teachingNow),
      izin: count(row => row.status === 'izin'), sakit: count(row => row.status === 'sakit'), alpa: count(row => row.status === 'alpa'),
      notYet: count(row => row.status === 'belum' && row.scheduled),
    },
  }
}

export function weekSummary(sql: SqlStorage, userId: number, branchId: number | null): WeekSummary | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const today = localDate(zone(sql))
  const from = addDays(today, -6)
  const rows = sql.exec<{ date: string; status: AttendanceStatus; n: number }>('SELECT date, status, count(*) AS n FROM bimbel_attendance WHERE branch_id = ? AND date >= ? AND date <= ? GROUP BY date, status', scope.branch!.id, from, today).toArray()
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map(date => {
    const pick = (status: AttendanceStatus) => rows.find(row => row.date === date && row.status === status)?.n ?? 0
    return { date, hadir: pick('hadir'), izin: pick('izin'), sakit: pick('sakit'), alpa: pick('alpa') }
  })
  return { days }
}

const monthRange = (bulan: string | null, today: string) => {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(bulan ?? '')
  const month = match ? `${match[1]}-${match[2]}` : today.slice(0, 7)
  const year = Number(month.slice(0, 4)); const m = Number(month.slice(5))
  return { month, from: `${month}-01`, to: m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, '0')}-01` }
}

const hours = (rows: { check_in_at: string | null; check_out_at: string | null }[]) => {
  const spans = rows.filter(row => row.check_in_at && row.check_out_at).map(row => (new Date(row.check_out_at!).getTime() - new Date(row.check_in_at!).getTime()) / 3_600_000)
  return spans.length ? Math.round((spans.reduce((a, b) => a + b, 0) / spans.length) * 10) / 10 : null
}

/** A month table per teacher of the branch: days present, permission, sick, absent, average hours. */
export function monthSummary(sql: SqlStorage, userId: number, branchId: number | null, bulan: string | null): { month: string; rows: MonthRow[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const range = monthRange(bulan, localDate(zone(sql)))
  const teachers = sql.exec<{ id: number; name: string }>(`SELECT t.id, t.name FROM bimbel_teachers t JOIN bimbel_teacher_branches tb ON tb.teacher_id = t.id AND tb.branch_id = ? WHERE t.active = 1 ORDER BY t.name COLLATE NOCASE`, scope.branch!.id).toArray()
  const records = sql.exec<Row>('SELECT * FROM bimbel_attendance WHERE branch_id = ? AND date >= ? AND date < ?', scope.branch!.id, range.from, range.to).toArray()
  return {
    month: range.month,
    rows: teachers.map((teacher) => {
      const own = records.filter(row => row.teacher_id === teacher.id)
      const n = (status: AttendanceStatus) => own.filter(row => row.status === status).length
      return { teacherId: teacher.id, name: teacher.name, hadir: n('hadir'), izin: n('izin'), sakit: n('sakit'), alpa: n('alpa'), averageHours: hours(own) }
    }),
  }
}

/** The teacher's own month: totals and one line per day, plus today's record. */
export function myAttendance(sql: SqlStorage, userId: number, bulan: string | null): MyAttendance | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'guru')
  if (denied) return denied
  const today = localDate(zone(sql))
  const range = monthRange(bulan, today)
  const rows = sql.exec<Row & { branch_name: string }>(`SELECT a.*, b.name AS branch_name FROM bimbel_attendance a JOIN bimbel_branches b ON b.id = a.branch_id WHERE a.teacher_id = ? AND a.date >= ? AND a.date < ? ORDER BY a.date DESC`, actor.teacherId, range.from, range.to).toArray()
  const record = (row: Row & { branch_name: string }): DayRecord => ({ date: row.date, status: row.status, checkIn: timeOf(sql, row.check_in_at), checkOut: timeOf(sql, row.check_out_at), method: row.method, note: row.note, branchName: row.branch_name })
  const todayRow = sql.exec<Row & { branch_name: string }>(`SELECT a.*, b.name AS branch_name FROM bimbel_attendance a JOIN bimbel_branches b ON b.id = a.branch_id WHERE a.teacher_id = ? AND a.date = ?`, actor.teacherId, today).toArray()[0]
  const n = (status: AttendanceStatus) => rows.filter(row => row.status === status).length
  return { today: todayRow ? record(todayRow) : null, todayDate: today, month: range.month, totals: { hadir: n('hadir'), izin: n('izin'), sakit: n('sakit'), alpa: n('alpa'), hours: hours(rows) }, days: rows.map(record) }
}

