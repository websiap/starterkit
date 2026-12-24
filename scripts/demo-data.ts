// The demo data of `bun run seed` (scripts/seed.mjs), as import batches. Pure, no I/O: tested in
// src/features/absensi/demo-data.test.ts. Every person and place is fictional.
import { isDayOff, workHours } from '../src/features/attendance/hours'
import { IMPORT_BATCH_MAX, type ImportAttendance, type ImportBatch, type ImportLeave, type ImportLocation, type ImportOvertime, type ImportUser } from '../src/features/legacy/contract'
import type { LeaveStatus, LeaveType } from '../src/features/leave/contract'
import { LATE_TOLERANCE_MIN } from './zaduna'

const OFFSET_MIN = 420 // Asia/Jakarta, the app's default timezone
const DAY_MS = 86_400_000

const SHIFTS = [
  { name: 'Pagi', start_time: '08:00', end_time: '16:00' },
  { name: 'Siang', start_time: '14:00', end_time: '22:00' },
  { name: 'Malam', start_time: '22:00', end_time: '06:00' },
]
const LOCATIONS: ImportLocation[] = [
  { name: 'Kantor Pusat', latitude: -6.2, longitude: 106.816666, radius_m: 100 },
  { name: 'Gudang', latitude: -6.19, longitude: 106.83, radius_m: 150 },
]
/** National holidays that fall on the same date every year; the others move and are left to the admin. */
const FIXED_HOLIDAYS = [['01-01', 'Tahun Baru Masehi'], ['05-01', 'Hari Buruh Internasional'], ['06-01', 'Hari Lahir Pancasila'], ['08-17', 'Hari Kemerdekaan RI'], ['12-25', 'Hari Raya Natal']] as const

/** Chances per work day; `dayOff` per Sunday or holiday. Whoever is not mentioned under a habit rarely has it. */
type Habits = { late: number; absent: number; forget: number; early: number; overtime: number; dayOff: number }
const STEADY: Habits = { late: 0.03, absent: 0.01, forget: 0.01, early: 0.02, overtime: 0.05, dayOff: 0 }
type Person = { username: string; name: string; position: string; shift: string; locations: string[]; habits?: Partial<Habits>; joined: string | { workDaysAgo: number }; leftWorkDaysAgo?: number }
const PEOPLE: Person[] = [
  { username: 'andi', name: 'Andi Pratama', position: 'Supervisor', shift: 'Pagi', locations: ['Kantor Pusat', 'Gudang'], habits: { overtime: 0.15 }, joined: '2021-03-01' },
  { username: 'siti', name: 'Siti Rahmawati', position: 'Admin Kantor', shift: 'Pagi', locations: ['Kantor Pusat'], joined: '2022-07-18' },
  { username: 'dewi', name: 'Dewi Lestari', position: 'Keuangan', shift: 'Pagi', locations: ['Kantor Pusat'], habits: { overtime: 0.2 }, joined: '2021-09-06' },
  { username: 'rudi', name: 'Rudi Hartono', position: 'Pemasaran', shift: 'Pagi', locations: ['Kantor Pusat'], habits: { late: 0.35, early: 0.1, absent: 0.05 }, joined: '2023-02-13' },
  { username: 'maya', name: 'Maya Anggraini', position: 'Pemasaran', shift: 'Pagi', locations: ['Kantor Pusat'], habits: { late: 0.08 }, joined: '2023-05-02' },
  { username: 'fajar', name: 'Fajar Nugroho', position: 'Kasir', shift: 'Siang', locations: ['Kantor Pusat'], habits: { forget: 0.12, late: 0.08 }, joined: '2024-01-08' },
  { username: 'rina', name: 'Rina Wulandari', position: 'Kasir', shift: 'Siang', locations: ['Kantor Pusat'], joined: '2024-01-08' },
  { username: 'agus', name: 'Agus Setiawan', position: 'Staf Gudang', shift: 'Pagi', locations: ['Gudang'], habits: { overtime: 0.3, dayOff: 0.3 }, joined: '2022-11-21' },
  { username: 'yoga', name: 'Yoga Saputra', position: 'Staf Gudang', shift: 'Siang', locations: ['Gudang'], habits: { late: 0.12, dayOff: 0.1 }, joined: '2024-06-03' },
  { username: 'bambang', name: 'Bambang Susilo', position: 'Satpam', shift: 'Malam', locations: ['Kantor Pusat'], habits: { overtime: 0.1 }, joined: '2020-08-10' },
  { username: 'joko', name: 'Joko Santoso', position: 'Satpam', shift: 'Malam', locations: ['Gudang'], habits: { late: 0.1, forget: 0.05 }, joined: '2023-10-16' },
  // Joined while the data runs, and left while it runs: the recap counts both for part of a month.
  { username: 'nadia', name: 'Nadia Putri', position: 'Staf Magang', shift: 'Pagi', locations: ['Kantor Pusat'], habits: { late: 0.1 }, joined: { workDaysAgo: 18 } },
  { username: 'hendra', name: 'Hendra Gunawan', position: 'Pemasaran', shift: 'Pagi', locations: ['Kantor Pusat'], habits: { absent: 0.1 }, joined: '2022-04-04', leftWorkDaysAgo: 32 },
]

const LATE_TODAY = 'rudi'

/** `from` and `to` in work days from today (0 is today, negative is past). */
const LEAVE: { username: string; type: LeaveType; from: number; to: number; reason: string; status: LeaveStatus }[] = [
  { username: 'rina', type: 'special', from: -44, to: -43, reason: 'Pernikahan adik kandung', status: 'approved' },
  { username: 'siti', type: 'annual', from: -30, to: -28, reason: 'Pulang kampung menengok orang tua', status: 'approved' },
  { username: 'yoga', type: 'sick', from: -20, to: -19, reason: 'Demam, disarankan dokter istirahat dua hari', status: 'approved' },
  { username: 'rudi', type: 'sick', from: -12, to: -12, reason: 'Sakit gigi, ke dokter', status: 'approved' },
  { username: 'rudi', type: 'annual', from: -6, to: -5, reason: 'Urusan keluarga', status: 'rejected' },
  { username: 'maya', type: 'sick', from: 0, to: 0, reason: 'Flu dan batuk', status: 'approved' },
  { username: 'joko', type: 'special', from: 2, to: 2, reason: 'Mengurus perpanjangan SIM', status: 'pending' },
  { username: 'siti', type: 'annual', from: 6, to: 8, reason: 'Liburan keluarga', status: 'pending' },
  { username: 'agus', type: 'annual', from: 10, to: 11, reason: 'Acara keluarga di luar kota', status: 'pending' },
]

/** Incidental overtime: work days from today, and local start and end in minutes from midnight (outside the person's shift). */
const OVERTIME = [
  { username: 'agus', day: -38, start: 1140, end: 1290, instruction: 'Bongkar muat kiriman yang datang malam', detail: 'Dua truk, selesai semua' },
  { username: 'andi', day: -25, start: 1110, end: 1230, instruction: 'Dampingi teknisi memperbaiki listrik gudang', detail: '' },
  { username: 'agus', day: -16, start: 1140, end: 1320, instruction: 'Stok opname gudang', detail: 'Selisih dicatat di buku gudang' },
  { username: 'dewi', day: -9, start: 1140, end: 1260, instruction: 'Tutup buku bulanan', detail: '' },
  { username: 'andi', day: -2, start: 1140, end: 1215, instruction: 'Persiapan rapat pelanggan', detail: '' },
]

export type Demo = { batches: ImportBatch[]; from: string; today: string }

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
/** `minutes` after local midnight of `date` (may pass 1440), as an instant. */
const instant = (date: string, minutes: number) => new Date(Date.parse(`${date}T00:00:00Z`) + (minutes - OFFSET_MIN) * 60_000).toISOString()

/** A generator that depends only on `key`, so a person's day looks the same whenever the seed runs. */
function randomFor(key: string) {
  let state = 2166136261
  for (const char of key) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  return { next, between: (low: number, high: number) => low + Math.floor(next() * (high - low + 1)) }
}

/**
 * About three months of attendance up to `now` (from the first of the month two months back): nothing lies in the
 * future, and whoever is still at work has no check-out yet. `passwordHash` (bcrypt) is given to every active employee,
 * who must replace it at the first login.
 */
export function buildDemo({ now, passwordHash }: { now: Date; passwordHash: string }): Demo {
  const today = new Date(now.getTime() + OFFSET_MIN * 60_000).toISOString().slice(0, 10)
  const from = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 3, 1)).toISOString().slice(0, 10)
  const past = (iso: string) => Date.parse(iso) <= now.getTime()

  const years = [...new Set([from.slice(0, 4), today.slice(0, 4), addDays(today, 31).slice(0, 4)])]
  const holidays = years.flatMap((year) => FIXED_HOLIDAYS.map(([day, name]) => ({ date: `${year}-${day}`, name })))
  const holidayDates = new Set(holidays.map((holiday) => holiday.date))
  const dayOff = (date: string) => isDayOff(date, holidayDates.has(date))
  /** The `n`th work day from today; 0 is today itself, even on a day off. */
  const workDay = (n: number) => {
    let date = today
    for (let left = Math.abs(n); left > 0;) { date = addDays(date, Math.sign(n)); if (!dayOff(date)) left-- }
    return date
  }

  const joinedOn = (person: Person) => typeof person.joined === 'string' ? person.joined : workDay(-person.joined.workDaysAgo)
  const users = PEOPLE.map((person, index): ImportUser => {
    const active = person.leftWorkDaysAgo === undefined
    return { username: person.username, password_hash: active ? passwordHash : null, active, role: 'member', name: person.name, position: person.position,
      shift: person.shift, locations: person.locations, phone: `0800-0000-${String(index + 1).padStart(4, '0')}`, joined_on: joinedOn(person) }
  })

  const leave = LEAVE.map(({ from: first, to: last, ...rest }): ImportLeave => {
    const start = workDay(first)
    // Sick leave is filed that morning, other leave some days ahead; an open request always in the past two days.
    const filed = rest.status === 'pending' ? new Date(now.getTime() - DAY_MS * (1 + first / 20)).toISOString() : instant(addDays(start, rest.type === 'sick' ? 0 : -5), 390)
    const created = past(filed) ? filed : now.toISOString()
    const decided = new Date(Math.min(now.getTime(), Date.parse(created) + 90 * 60_000)).toISOString()
    return { ...rest, start_date: start, end_date: workDay(last), created_at: created, decided_at: rest.status === 'pending' ? null : decided }
  })
  const onLeave = (username: string, date: string) => leave.some((row) => row.username === username && row.status === 'approved' && row.start_date <= date && date <= row.end_date)

  const attendance: ImportAttendance[] = []
  for (const person of PEOPLE) {
    const habits = { ...STEADY, ...person.habits }
    const shift = SHIFTS.find((candidate) => candidate.name === person.shift)!
    const start = minutesOf(shift.start_time)
    const end = minutesOf(shift.end_time) + (shift.end_time < shift.start_time ? 1440 : 0)
    const last = person.leftWorkDaysAgo === undefined ? today : workDay(-person.leftWorkDaysAgo)
    const joined = joinedOn(person)
    for (let date = joined > from ? joined : from; date <= last; date = addDays(date, 1)) {
      const { next, between } = randomFor(`${person.username} ${date}`)
      const off = dayOff(date)
      const stayedHome = next() < (off ? 1 - habits.dayOff : habits.absent)
      if (onLeave(person.username, date) || (stayedHome && (off || date !== today))) continue
      // The dashboard always has someone late to show, once the morning shift has begun.
      const late = next() < habits.late || (date === today && person.username === LATE_TODAY)
      const inMinutes = start + (late ? between(LATE_TOLERANCE_MIN + 1, 75) : between(-20, 9))
      const leaves = next()
      const outMinutes = leaves < habits.early ? end - between(20, 70) : leaves < habits.early + habits.overtime ? end + between(45, 150) : end + between(0, 12)
      const inAt = instant(date, inMinutes); const outAt = instant(date, outMinutes)
      if (!past(inAt)) continue
      const hasOut = past(outAt) && next() >= habits.forget
      const hours = workHours({ shift, dayOff: off, inMinutes, outMinutes: hasOut ? outMinutes : null })
      const place = person.locations[between(0, person.locations.length - 1)]
      const location = LOCATIONS.find((candidate) => candidate.name === place)!
      // Within about 40 m of the point, inside every radius.
      const near = (value: number) => Number((value + between(-25, 25) / 100_000).toFixed(6))
      attendance.push({
        username: person.username, date, location: location.name,
        check_in_at: inAt, check_in_lat: near(location.latitude), check_in_lng: near(location.longitude),
        check_out_at: hasOut ? outAt : null, check_out_lat: hasOut ? near(location.latitude) : null, check_out_lng: hasOut ? near(location.longitude) : null,
        late: !off && hours.late_min > LATE_TOLERANCE_MIN, ...hours, shift_start: shift.start_time, shift_end: shift.end_time,
      })
    }
  }

  const overtime = OVERTIME.map(({ username, day, start, end, instruction, detail }): ImportOvertime => {
    const date = workDay(day)
    const place = LOCATIONS.find((location) => location.name === PEOPLE.find((person) => person.username === username)!.locations[0])!
    return { username, date, instruction, detail, start_at: instant(date, start), start_lat: place.latitude, start_lng: place.longitude, end_at: instant(date, end), end_lat: place.latitude, end_lng: place.longitude }
  })

  const batches: ImportBatch[] = [{ kind: 'master', shifts: SHIFTS, locations: LOCATIONS, holidays }, { kind: 'users', users }]
  for (let i = 0; i < attendance.length; i += IMPORT_BATCH_MAX) batches.push({ kind: 'attendance', rows: attendance.slice(i, i + IMPORT_BATCH_MAX) })
  batches.push({ kind: 'overtime', rows: overtime }, { kind: 'leave', rows: leave })
  return { batches, from, today }
}
