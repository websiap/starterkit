// Reads the MySQL dump of the old app (zaduna-absen) and turns it into import batches. Pure functions, no I/O: tested in
// tests/legacy-import.test.ts. `scripts/import-zaduna.ts` is the command line around it.
import { isDayOff, workHours } from '../src/features/attendance/hours'
import { IMPORT_BATCH_MAX, type ImportAttendance, type ImportBatch, type ImportLocation, type ImportOvertime, type ImportUser, USERNAME } from '../src/features/legacy/contract'

export type Table = Record<string, string | number | null>[]
export type Dump = Record<string, Table>

/** Late tolerance of the new app's default. The old app had none, so its rows carry no late flag: it is derived from the minutes. */
export const LATE_TOLERANCE_MIN = 15
const RECENT_DAYS = 90

/** Every `INSERT INTO `table` (columns) VALUES (…),(…);` of a mysqldump/phpMyAdmin dump, as rows keyed by column. */
export function parseDump(sql: string): Dump {
  const dump: Dump = {}
  const header = /INSERT INTO `(\w+)` \(([^)]*)\) VALUES\s*/g
  let match: RegExpExecArray | null
  while ((match = header.exec(sql))) {
    const columns = match[2]!.split(',').map((column) => column.trim().replace(/`/g, ''))
    const rows = (dump[match[1]!] ??= [])
    let i = header.lastIndex
    for (;;) {
      while (sql[i] === ' ' || sql[i] === '\n' || sql[i] === '\r' || sql[i] === ',') i++
      if (sql[i] !== '(') break
      i++
      const values: (string | number | null)[] = []
      for (;;) {
        while (sql[i] === ' ') i++
        if (sql[i] === "'") {
          let text = ''
          i++
          for (; i < sql.length; i++) {
            const char = sql[i]!
            if (char === '\\') { const next = sql[++i]!; text += next === 'n' ? '\n' : next === 'r' ? '\r' : next === 't' ? '\t' : next === '0' ? '\0' : next }
            else if (char === "'") { if (sql[i + 1] === "'") { text += "'"; i++ } else break }
            else text += char
          }
          i++
          values.push(text)
        } else {
          const start = i
          while (sql[i] !== ',' && sql[i] !== ')') i++
          const raw = sql.slice(start, i).trim()
          values.push(raw.toUpperCase() === 'NULL' ? null : Number(raw))
        }
        while (sql[i] === ' ') i++
        if (sql[i] === ',') { i++; continue }
        i++ // the closing )
        break
      }
      rows.push(Object.fromEntries(columns.map((column, index) => [column, values[index] ?? null])))
    }
    header.lastIndex = i
  }
  return dump
}

export type Plan = {
  batches: ImportBatch[]
  /** Human-readable numbers and everything that was left out, for the person running the import. */
  report: string[]
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const clock = (value: unknown) => /^\d{2}:\d{2}(:\d{2})?$/.test(text(value)) ? text(value).slice(0, 5) : null
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const fix = (value: unknown, limit: number) => typeof value === 'number' && Number.isFinite(value) && value !== 0 && Math.abs(value) <= limit ? value : null
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value

/** Wall-clock date and time in the old app's timezone as an ISO instant. `offsetMin` is minutes ahead of UTC (WIB: 420). */
const instant = (date: string, hhmm: string, offsetMin: number) => new Date(Date.parse(`${date}T${hhmm}:00Z`) - offsetMin * 60_000).toISOString()

const chunks = <T>(items: T[]) => Array.from({ length: Math.ceil(items.length / IMPORT_BATCH_MAX) }, (_, i) => items.slice(i * IMPORT_BATCH_MAX, (i + 1) * IMPORT_BATCH_MAX))

export function buildPlan(dump: Dump, { offsetMin = 420, until = new Date().toISOString().slice(0, 10) }: { offsetMin?: number; until?: string } = {}): Plan {
  const report: string[] = []
  const rows = (name: string) => dump[name] ?? []
  const skip = (count: number, what: string) => { if (count) report.push(`Dilewati: ${count} ${what}`) }

  const shifts = rows('tb_shift').flatMap((row) => {
    const start = clock(row.time_in); const end = clock(row.time_out); const name = text(row.nama_shift)
    return name && start && end ? [{ name, start_time: start, end_time: end }] : []
  })
  const locations: ImportLocation[] = rows('tb_lokasi').flatMap((row) => {
    const name = text(row.lokasi); const radius = Math.round(Number(row.radius))
    if (!name || fix(row.latitude, 90) === null || fix(row.longitude, 180) === null) return []
    const clamped = Math.min(5000, Math.max(10, Number.isFinite(radius) ? radius : 100))
    if (clamped !== radius) report.push(`Radius lokasi ${name} diubah dari ${row.radius} menjadi ${clamped} m (batas aplikasi 10–5000).`)
    return [{ name, latitude: row.latitude as number, longitude: row.longitude as number, radius_m: clamped }]
  })
  const holidays = rows('tb_libur').flatMap((row) => isDate(row.tgl) && text(row.ket) && text(row.sttus).toLowerCase() === 'libur' ? [{ date: row.tgl, name: text(row.ket).slice(0, 100) }] : [])
  const holidayDates = new Set(holidays.map((holiday) => holiday.date))

  // The old app lets an employee pick the shift every day; the new one gives each employee a fixed shift. Use the one they used most in the last 90 days of their data.
  const shiftNames = new Set(shifts.map((shift) => shift.name))
  const usage = new Map<string, Map<string, number>>()
  const lastDate = new Map<string, string>()
  const usernameOf = (value: unknown) => text(value).toLowerCase()
  for (const row of rows('tb_absensi')) {
    const user = usernameOf(row.uname)
    if (isDate(row.tglabsen) && row.tglabsen > (lastDate.get(user) ?? '')) lastDate.set(user, row.tglabsen)
  }
  for (const row of rows('tb_absensi')) {
    const user = usernameOf(row.uname); const shift = text(row.shift)
    if (!isDate(row.tglabsen) || !shiftNames.has(shift) || row.tglabsen < addDays(lastDate.get(user)!, -RECENT_DAYS)) continue
    const counts = usage.get(user) ?? new Map<string, number>()
    counts.set(shift, (counts.get(shift) ?? 0) + 1)
    usage.set(user, counts)
  }
  const favourite = (user: string) => [...(usage.get(user) ?? [])].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null

  const users: ImportUser[] = []
  const locationOf = new Map<string, string>()
  for (const [table, role] of [['tb_user', 'member'], ['tb_admin', 'admin']] as const) {
    for (const row of rows(table)) {
      const username = usernameOf(row.username); const hash = text(row.password); const name = text(row.nama_user) || username
      if (!USERNAME.test(username) || !/^\$2[aby]\$/.test(hash) || users.some((user) => user.username === username)) { report.push(`Akun dilewati: ${JSON.stringify(row.username)} (username atau hash tidak valid, atau kembar)`); continue }
      const location = text(row.lok)
      if (role === 'member' && location) locationOf.set(username, location)
      users.push({ username, password_hash: hash, active: true, role, name: name.slice(0, 255), position: text(row.jabatan).slice(0, 100), shift: role === 'member' ? favourite(username) : null, locations: role === 'member' && location ? [location] : [] })
    }
  }
  // Former employees: they have history but no account any more. Keep the history on inactive accounts (deactivate, never delete).
  const former = new Set<string>()
  for (const row of [...rows('tb_absensi'), ...rows('tb_simks')]) {
    const username = usernameOf(row.uname)
    if (USERNAME.test(username) && !users.some((user) => user.username === username)) former.add(username)
  }
  for (const username of [...former].sort()) users.push({ username, password_hash: null, active: false, role: 'member', name: username, position: '', shift: favourite(username), locations: [] })
  if (former.size) report.push(`Akun nonaktif untuk mantan karyawan (riwayat dipertahankan, tidak bisa login): ${[...former].sort().join(', ')}.`)
  const known = new Set(users.map((user) => user.username))

  const byDay = new Map<string, ImportAttendance>()
  let badRow = 0; let noCheckIn = 0; let future = 0; let duplicates = 0
  for (const row of rows('tb_absensi')) {
    const username = usernameOf(row.uname); const date = row.tglabsen
    const inTime = clock(row.time_in)
    if (!known.has(username) || !isDate(date) || !inTime) { badRow++; continue }
    if (row.flag_masuk !== 1) { noCheckIn++; continue }
    if (date > until) { future++; continue }
    const inMinutes = minutesOf(inTime)
    const outTime = row.flag_pulang === 1 ? clock(row.time_out) : null
    // 00:00 means "not set" in the old data; a time_out equal to time_in is a double tap, not a 24-hour stay.
    const hasOut = outTime !== null && outTime !== '00:00' && outTime !== inTime
    const outMinutes = hasOut ? (minutesOf(outTime) <= inMinutes ? minutesOf(outTime) + 1440 : minutesOf(outTime)) : null
    const start = clock(row.jammasuk); const end = clock(row.jampulang)
    const shift = start && end && !(start === '00:00' && end === '00:00') ? { start_time: start, end_time: end } : null
    const dayOff = isDayOff(date, holidayDates.has(date))
    const hours = workHours({ shift, dayOff, inMinutes, outMinutes })
    const record: ImportAttendance = {
      username, date, location: locationOf.get(username) ?? null,
      check_in_at: instant(date, inTime, offsetMin), check_in_lat: fix(row.lat_in, 90), check_in_lng: fix(row.long_in, 180),
      check_out_at: outMinutes === null ? null : instant(addDays(date, Math.floor(outMinutes / 1440)), `${String(Math.floor((outMinutes % 1440) / 60)).padStart(2, '0')}:${String(outMinutes % 60).padStart(2, '0')}`, offsetMin),
      check_out_lat: hasOut ? fix(row.lat_out, 90) : null, check_out_lng: hasOut ? fix(row.long_out, 180) : null,
      late: !dayOff && hours.late_min > LATE_TOLERANCE_MIN, ...hours,
      shift_start: shift?.start_time ?? null, shift_end: shift?.end_time ?? null,
    }
    // The old app allowed a second row for the same day; keep the one with a check-out, otherwise the first.
    const key = `${username} ${date}`
    const existing = byDay.get(key)
    if (existing) { duplicates++; if (existing.check_out_at === null && record.check_out_at !== null) byDay.set(key, record) } else byDay.set(key, record)
  }
  const attendance = [...byDay.values()]
  skip(badRow, 'baris absensi dengan username kosong/tidak valid atau tanggal/jam tidak valid')
  skip(noCheckIn, 'baris absensi tanpa tanda masuk')
  skip(future, `baris absensi bertanggal setelah ${until}`)
  skip(duplicates, 'baris absensi kembar pada hari yang sama (satu per hari dipertahankan)')

  const overtime: ImportOvertime[] = []
  const seen = new Set<string>()
  let badOvertime = 0
  for (const row of rows('tb_simks')) {
    const username = usernameOf(row.uname); const date = row.tglabsen
    const inTime = clock(row.time_in); const outTime = clock(row.time_out)
    if (!known.has(username) || !isDate(date) || (!inTime && !outTime) || date > until || seen.has(`ot ${username} ${date}`)) { badOvertime++; continue }
    seen.add(`ot ${username} ${date}`)
    const nextDay = inTime && outTime && minutesOf(outTime) <= minutesOf(inTime)
    overtime.push({
      username, date, instruction: text(row.intruksi).slice(0, 500), detail: text(row.lemburan).slice(0, 500),
      start_at: inTime ? instant(date, inTime, offsetMin) : null, start_lat: fix(row.lat_in, 90), start_lng: fix(row.long_in, 180),
      end_at: outTime ? instant(nextDay ? addDays(date, 1) : date, outTime, offsetMin) : null, end_lat: fix(row.lat_out, 90), end_lng: fix(row.long_out, 180),
    })
  }
  skip(badOvertime, 'baris lembur insidental (tanpa jam, tanggal setelah batas, atau kembar)')

  report.unshift(`Akan diimpor: ${shifts.length} shift, ${locations.length} lokasi, ${holidays.length} hari libur, ${users.length} akun (${users.filter((user) => user.role === 'admin').length} admin), ${attendance.length} absensi, ${overtime.length} lembur insidental.`)
  const withoutShift = users.filter((user) => user.role === 'member' && !user.shift)
  if (withoutShift.length) report.push(`Tanpa shift (belum pernah absen): ${withoutShift.map((user) => user.username).join(', ')}. Atur di Karyawan.`)
  const lastIn = attendance.reduce((max, row) => row.date > max ? row.date : max, '')
  if (lastIn) report.push(`Absensi terakhir: ${lastIn}.`)

  const batches: ImportBatch[] = [{ kind: 'master', shifts, locations, holidays }]
  for (const group of chunks(users)) batches.push({ kind: 'users', users: group })
  for (const group of chunks(attendance)) batches.push({ kind: 'attendance', rows: group })
  for (const group of chunks(overtime)) batches.push({ kind: 'overtime', rows: group })
  return { batches, report }
}
