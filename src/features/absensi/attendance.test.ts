import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AttendanceRecord, AttendanceRow, MonthContext, Position, TodayStatus } from '@/features/attendance/contract'
import { checkIn, checkOut, getToday, isLate, localTime, monthContext } from '@/features/attendance/server'
import type { Failure } from '@/features/common/contract'
import type { Employee } from '@/features/employees/contract'
import type { ListPage } from '@/features/list/contract'
import type { Location } from '@/features/locations/contract'
import type { Shift } from '@/features/shifts/contract'
import type { Requested } from '@/features/review/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf, jpegDataUrl } from './test-helpers'
import { saveSettings } from './team'

const PHOTO = 'attendance/test.jpg'
const JPEG = jpegDataUrl()
const CENTER = { latitude: -6.2, longitude: 106.816666 }
const near: Position = { ...CENTER, latitude: CENTER.latitude + 0.00045, accuracy: 10 } // about 50 m from the center
const far: Position = { ...CENTER, latitude: CENTER.latitude + 0.01, accuracy: 10 } // about 1.1 km
// Jakarta is UTC+7: 01:00Z is 08:00 on the same date.
const at = (time: string, day = '2026-11-09') => new Date(`${day}T${time}:00Z`)

async function post<T>(path: string, cookie: string, body: unknown) {
  const response = await call(path, { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  return response.json<T>()
}

/** Admin plus one employee (Pagi 08:00–16:00, one 100 m location) who has replaced the temporary password. */
async function setup(extra: { shift?: Record<string, unknown>; extraLocations?: Record<string, unknown>[] } = {}) {
  const { cookie: admin } = await bootstrapAdmin()
  const shift = await post<Shift>('/api/admin/shifts', admin, extra.shift ?? { name: 'Pagi', start_time: '08:00', end_time: '16:00' })
  const location = await post<Location>('/api/admin/locations', admin, { name: 'Kantor', ...CENTER, radius_m: 100 })
  const more = []
  for (const body of extra.extraLocations ?? []) more.push(await post<Location>('/api/admin/locations', admin, body))
  const employee = await post<Employee>('/api/admin/employees', admin, {
    username: 'alice', password: PASSWORD, name: 'Alice', position: '', phone: '', address: '', joined_on: null, shift_id: shift.id, base_salary: null,
    location_ids: [location.id, ...more.map((l) => l.id)],
  })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-alice-123!' } })
  const alice = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: 'Permanent-alice-123!' } }))
  return { admin, alice, userId: employee.user_id, shift, location, more }
}

const run = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
const rows = (sql: string) => run((s) => s.exec<{ n: number }>(`SELECT count(*) AS n FROM ${sql}`).one().n)
const ok = (result: AttendanceRecord | Requested | Failure) => { expect(result).not.toHaveProperty('requested'); expect(result).not.toHaveProperty('error'); return result as AttendanceRecord }
const failure = (result: AttendanceRecord | Requested | Failure, status: number, message?: RegExp) => {
  expect(result).toMatchObject({ status })
  if (message) expect((result as Failure).error).toMatch(message)
}

describe('time helpers', () => {
  it('computes local date and minutes in the timezone', () => {
    expect(localTime(at('01:00'), 'Asia/Jakarta')).toEqual({ date: '2026-11-09', minutes: 480 })
    // 17:30Z is already the next day in Jakarta (00:30) and Makassar (01:30).
    expect(localTime(new Date('2026-11-08T17:30:00Z'), 'Asia/Jakarta')).toEqual({ date: '2026-11-09', minutes: 30 })
    expect(localTime(new Date('2026-11-08T17:30:00Z'), 'Asia/Makassar')).toEqual({ date: '2026-11-09', minutes: 90 })
    expect(localTime(new Date('2026-11-08T16:59:00Z'), 'Asia/Jakarta').date).toBe('2026-11-08')
  })

  it('treats the tolerance as on time and compares a day shift on the same day', () => {
    const day = { start_time: '08:00', end_time: '16:00' }
    expect(isLate(8 * 60 + 15, day, 15)).toBe(false)
    expect(isLate(8 * 60 + 16, day, 15)).toBe(true)
    expect(isLate(7 * 60, day, 15)).toBe(false)
    expect(isLate(8 * 60, day, 0)).toBe(false)
    expect(isLate(8 * 60 + 1, day, 0)).toBe(true)
    expect(isLate(20 * 60 + 30, day, 15)).toBe(true)
  })

  it('compares a shift that ends the next day on a 24-hour circle', () => {
    const night = { start_time: '22:00', end_time: '06:00' }
    expect(isLate(21 * 60 + 50, night, 15)).toBe(false)
    expect(isLate(22 * 60 + 15, night, 15)).toBe(false)
    expect(isLate(22 * 60 + 16, night, 15)).toBe(true)
    expect(isLate(60, night, 15)).toBe(true)
    expect(isLate(20 * 60, night, 15)).toBe(false)
  })
})

describe('check-in', () => {
  it('records position, local date, location, and on-time status', async () => {
    const { userId, location } = await setup()
    const record = ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:15'))))
    expect(record).toMatchObject({ date: '2026-11-09', late: false, location_id: location.id, location_name: 'Kantor', check_out_at: null })
    expect(record.check_in_at).toBe('2026-11-09T01:15:00.000Z')
  })

  it('flags a check-in after the tolerance as late', async () => {
    const { userId } = await setup()
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:16')))).late).toBe(true)
  })

  it('refuses outside every radius and stores nothing', async () => {
    const { userId } = await setup()
    failure(await run((sql) => checkIn(sql, userId, far, PHOTO, at('01:00'))), 403, /di luar radius.*Kantor/)
    expect(await rows('attendance')).toBe(0)
  })

  it('accepts any assigned location and records the one that matched', async () => {
    const { userId, more } = await setup({ extraLocations: [{ name: 'Cabang', latitude: CENTER.latitude + 0.01, longitude: CENTER.longitude, radius_m: 100 }] })
    expect(ok(await run((sql) => checkIn(sql, userId, far, PHOTO, at('01:00')))).location_id).toBe(more[0]!.id)
  })

  it('refuses a weak GPS fix', async () => {
    const { userId } = await setup()
    failure(await run((sql) => checkIn(sql, userId, { ...near, accuracy: 500 }, PHOTO, at('01:00'))), 422, /GPS/)
    expect(ok(await run((sql) => checkIn(sql, userId, { ...near, accuracy: null }, PHOTO, at('01:00')))).late).toBe(false)
  })

  it('allows one check-in per day', async () => {
    const { userId } = await setup()
    ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:00'))))
    failure(await run((sql) => checkIn(sql, userId, near, PHOTO, at('02:00'))), 409, /check-out/)
    ok(await run((sql) => checkOut(sql, userId, near, PHOTO, at('09:00'))))
    failure(await run((sql) => checkIn(sql, userId, near, PHOTO, at('10:00'))), 409, /sudah check-in dan check-out/)
    expect(await rows('attendance')).toBe(1)
    // The next local day starts fresh.
    ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:00', '2026-11-10'))))
  })

  it('needs an employee profile, a shift, and an assigned location', async () => {
    const { admin, userId } = await setup()
    // The admin account has no employee profile: admins only manage data.
    failure(await run((sql) => checkIn(sql, 1, near, PHOTO, at('01:00'))), 403, /belum terdaftar sebagai karyawan/)
    const bare = await post<Employee>('/api/admin/employees', admin, { username: 'bob', password: PASSWORD, name: 'Bob', position: '', phone: '', address: '', joined_on: null, shift_id: null, base_salary: null, location_ids: [] })
    failure(await run((sql) => checkIn(sql, bare.user_id, near, PHOTO, at('01:00'))), 403, /belum punya shift/)
    await call(`/api/admin/employees/${bare.id}`, { method: 'PUT', cookie: admin, body: { name: 'Bob', position: '', phone: '', address: '', joined_on: null, shift_id: 1, base_salary: null, location_ids: [] } })
    failure(await run((sql) => checkIn(sql, bare.user_id, near, PHOTO, at('01:00'))), 403, /belum ditugaskan/)
    expect(userId).not.toBe(bare.user_id)
    expect(await rows('attendance')).toBe(0)
  })

  it('uses the configured timezone for the date and lateness', async () => {
    const { admin, userId } = await setup()
    await saveSettings(admin, { late_tolerance_min: 0, timezone: 'Asia/Makassar', allow_photo_upload: false, require_face: false })
    // 01:00Z is 09:00 in Makassar: an hour late for an 08:00 shift with no tolerance.
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:00')))).late).toBe(true)
    ok(await run((sql) => checkOut(sql, userId, near, PHOTO, at('09:00'))))
    // 17:30Z on the 9th is already the 10th in Makassar.
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, new Date('2026-11-09T17:30:00Z')))).date).toBe('2026-11-10')
  })
})

describe('check-out', () => {
  it('needs a check-in, the geofence, and happens once', async () => {
    const { userId } = await setup()
    failure(await run((sql) => checkOut(sql, userId, near, PHOTO, at('09:00'))), 409, /belum check-in/)
    ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:00'))))
    failure(await run((sql) => checkOut(sql, userId, far, PHOTO, at('09:00'))), 403, /di luar radius/)
    const done = ok(await run((sql) => checkOut(sql, userId, near, PHOTO, at('09:00'))))
    expect(done).toMatchObject({ check_out_at: '2026-11-09T09:00:00.000Z', check_out_lat: near.latitude })
    failure(await run((sql) => checkOut(sql, userId, near, PHOTO, at('09:30'))), 409, /sudah check-out/)
  })

  it('finds the open check-in of an overnight shift after midnight', async () => {
    const { userId } = await setup({ shift: { name: 'Malam', start_time: '22:00', end_time: '06:00' } })
    // 15:00Z is 22:00 WIB on the 9th; 23:00Z is 06:00 WIB on the 10th.
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('15:00')))).date).toBe('2026-11-09')
    const morning = at('23:00')
    const today = await run((sql) => getToday(sql, userId, morning))
    expect(today).toMatchObject({ date: '2026-11-10', record: { date: '2026-11-09', check_out_at: null } })
    expect(ok(await run((sql) => checkOut(sql, userId, near, PHOTO, morning))).check_out_at).toBe(morning.toISOString())
  })

  it('files a check-in after midnight under the evening the overnight shift began, so the next shift is not blocked', async () => {
    const { userId } = await setup({ shift: { name: 'Malam', start_time: '22:00', end_time: '06:00' } })
    // 17:20Z on the 9th is 00:20 WIB on the 10th: 140 minutes late for the shift of the 9th.
    const late = ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('17:20'))))
    expect(late).toMatchObject({ date: '2026-11-09', late: true, late_min: 140 })
    expect(ok(await run((sql) => checkOut(sql, userId, near, PHOTO, at('22:30'))))).toMatchObject({ early_min: 30, overtime_min: 0 })
    // Still inside that shift (05:40 WIB): it is done, not a new day.
    failure(await run((sql) => checkIn(sql, userId, near, PHOTO, at('22:40'))), 409)
    expect((await run((sql) => getToday(sql, userId, at('22:40')))).record).toMatchObject({ date: '2026-11-09' })
    // 21:55 WIB on the 10th: the next shift.
    expect((await run((sql) => getToday(sql, userId, at('14:55', '2026-11-10')))).record).toBeNull()
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('14:55', '2026-11-10'))))).toMatchObject({ date: '2026-11-10', late: false })
  })

  it('checks leave and days off on the day the overnight shift began', async () => {
    const { userId } = await setup({ shift: { name: 'Malam', start_time: '22:00', end_time: '06:00' } })
    await run((sql) => sql.exec(`INSERT INTO leave_requests (user_id, type, start_date, end_date, reason, status) VALUES (?, 'sick', '2026-11-10', '2026-11-10', 'x', 'approved')`, userId))
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('17:20')))).date).toBe('2026-11-09') // leave starts the next evening
    failure(await run((sql) => checkIn(sql, userId, near, PHOTO, at('17:20', '2026-11-10'))), 409)
    // 00:20 WIB on Monday the 16th belongs to Sunday the 15th: a day off, never late.
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('17:20', '2026-11-15'))))).toMatchObject({ date: '2026-11-15', late: false, late_min: 0 })
  })

  it('files a check-in just before a midnight shift under the day that shift begins', async () => {
    const { userId } = await setup({ shift: { name: 'Malam', start_time: '00:00', end_time: '08:00' } })
    // 16:50Z is 23:50 WIB on the 9th: 10 minutes early for the shift of the 10th.
    const first = ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('16:50'))))
    expect(first).toMatchObject({ date: '2026-11-10', late: false, late_min: 0 })
    expect((await run((sql) => getToday(sql, userId, at('16:55')))).record).toMatchObject({ id: first.id, check_out_at: null })
    expect(ok(await run((sql) => checkOut(sql, userId, near, PHOTO, at('01:05', '2026-11-10'))))).toMatchObject({ early_min: 0, overtime_min: 5 })
    // The same evening: the next shift, not a second check-in for the 10th.
    expect((await run((sql) => getToday(sql, userId, at('16:50', '2026-11-10')))).record).toBeNull()
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('16:50', '2026-11-10'))))).toMatchObject({ date: '2026-11-11', late: false })
    expect(ok(await run((sql) => checkOut(sql, userId, near, PHOTO, at('01:00', '2026-11-11'))))).toMatchObject({ early_min: 0, overtime_min: 0 })
    // Saturday 23:50 is the Sunday shift: a day off, all of it overtime.
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('16:50', '2026-11-14'))))).toMatchObject({ date: '2026-11-15', late: false })
    expect(ok(await run((sql) => checkOut(sql, userId, near, PHOTO, at('01:00', '2026-11-15'))))).toMatchObject({ overtime_min: 490 })
  })

  it('counts a check-out by the shift the check-in was recorded under', async () => {
    const { userId } = await setup()
    ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:00'))))
    await run((sql) => sql.exec(`UPDATE shifts SET start_time = '06:00', end_time = '12:00'`))
    expect(ok(await run((sql) => checkOut(sql, userId, near, PHOTO, at('09:00'))))).toMatchObject({ early_min: 0, overtime_min: 0 })
  })

  it('does not let a forgotten check-out block the next day', async () => {
    const { userId } = await setup()
    ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:00'))))
    expect(ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:00', '2026-11-10')))).date).toBe('2026-11-10')
    expect(await rows('attendance WHERE check_out_at IS NULL')).toBe(2)
  })
})

describe('today status', () => {
  it('describes the employee, shift, locations, and current record', async () => {
    const { userId, location } = await setup()
    const before = await run((sql) => getToday(sql, userId, at('00:30')))
    expect(before).toMatchObject({ date: '2026-11-09', record: null, late_tolerance_min: 15, timezone: 'Asia/Jakarta',
      employee: { name: 'Alice', shift: { name: 'Pagi', start_time: '08:00', end_time: '16:00' }, locations: [{ id: location.id, radius_m: 100 }] } })
    ok(await run((sql) => checkIn(sql, userId, near, PHOTO, at('01:00'))))
    expect((await run((sql) => getToday(sql, userId, at('02:00')))).record).toMatchObject({ date: '2026-11-09', check_out_at: null })
  })

  it('tells the client whether picking a photo is allowed (admin setting, off by default)', async () => {
    const { admin, alice } = await setup()
    const flag = async () => (await (await call('/api/attendance/today', { cookie: alice })).json<TodayStatus>()).allow_photo_upload
    expect(await flag()).toBe(false)
    await saveSettings(admin, { late_tolerance_min: 15, timezone: 'Asia/Jakarta', allow_photo_upload: true, require_face: false })
    expect(await flag()).toBe(true)
  })

  it('has no employee for an admin', async () => {
    const { admin } = await setup()
    const status = await (await call('/api/attendance/today', { cookie: admin })).json<TodayStatus>()
    expect(status.employee).toBeNull()
    expect(status.record).toBeNull()
  })
})

describe('attendance API', () => {
  it('checks in and out over HTTP and lists only the caller’s history', async () => {
    const { admin, alice } = await setup()
    const checkedIn = await call('/api/attendance/check-in', { method: 'POST', cookie: alice, body: { ...near, photo: JPEG } })
    expect(checkedIn.status).toBe(201)
    expect((await call('/api/attendance/check-in', { method: 'POST', cookie: alice, body: { ...near, photo: JPEG } })).status).toBe(409)
    const checkedOut = await call('/api/attendance/check-out', { method: 'POST', cookie: alice, body: { ...near, photo: JPEG } })
    expect(checkedOut.status).toBe(200)
    expect((await checkedOut.json<AttendanceRecord>()).check_out_at).not.toBeNull()
    const history = await (await call('/api/attendance', { cookie: alice })).json<ListPage<AttendanceRow>>()
    expect(history.total).toBe(1)
    expect(history.items[0]).toMatchObject({ location_name: 'Kantor' })
    expect((await (await call('/api/attendance', { cookie: admin })).json<ListPage<AttendanceRow>>()).total).toBe(0)
  })

  it('rejects bad positions and anonymous callers', async () => {
    const { alice } = await setup()
    for (const body of [{}, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: 181 }, { latitude: '1', longitude: 1 }, { ...near, accuracy: -1 }, { ...near, accuracy: 'x' }]) {
      expect((await call('/api/attendance/check-in', { method: 'POST', cookie: alice, body: { photo: JPEG, ...body } })).status).toBe(400)
    }
    expect((await call('/api/attendance/check-in', { method: 'POST', body: { ...near, photo: JPEG } })).status).toBe(401)
    expect((await call('/api/attendance/today')).status).toBe(401)
    expect((await call('/api/attendance')).status).toBe(401)
  })

  it('filters and sorts the history', async () => {
    const { alice, userId } = await setup()
    await run((sql) => {
      checkIn(sql, userId, near, PHOTO, at('01:00', '2026-10-30'))
      checkIn(sql, userId, near, PHOTO, at('02:00', '2026-11-02'))
      checkIn(sql, userId, near, PHOTO, at('01:10', '2026-11-03'))
    })
    const dates = async (query: string) => (await (await call(`/api/attendance${query}`, { cookie: alice })).json<ListPage<AttendanceRow>>()).items.map((r) => r.date)
    expect(await dates('')).toEqual(['2026-11-03', '2026-11-02', '2026-10-30'])
    expect(await dates('?sort=date')).toEqual(['2026-10-30', '2026-11-02', '2026-11-03'])
    expect(await dates('?q=2026-11')).toEqual(['2026-11-03', '2026-11-02'])
    expect(await dates('?status=late')).toEqual(['2026-11-02'])
    expect(await dates('?status=on_time&size=1&page=2')).toEqual(['2026-10-30'])
  })
})

describe('month context for the history page', () => {
  it('returns the month\'s holidays and the employee\'s own approved leave only', async () => {
    const { userId } = await setup()
    await run((sql) => {
      sql.exec("INSERT INTO holidays (date, name) VALUES ('2026-10-31', 'Oktober'), ('2026-11-10', 'Hari Pahlawan'), ('2026-12-01', 'Desember')")
      for (const [start, end, status] of [['2026-10-30', '2026-11-02', 'approved'], ['2026-11-20', '2026-11-21', 'pending'], ['2026-11-25', '2026-11-25', 'rejected'], ['2026-12-01', '2026-12-02', 'approved']]) {
        sql.exec("INSERT INTO leave_requests (user_id, type, start_date, end_date, reason, status) VALUES (?, 'sick', ?, ?, 'x', ?)", userId, start, end, status)
      }
      sql.exec("INSERT INTO leave_requests (user_id, type, start_date, end_date, reason, status) VALUES (1, 'annual', '2026-11-05', '2026-11-05', 'x', 'approved')")
    })
    const context = await run((sql) => monthContext(sql, userId, '2026-11', at('01:00', '2026-11-12')))
    expect(context.holidays).toEqual([{ date: '2026-11-10', name: 'Hari Pahlawan' }])
    expect(context.leave).toEqual([{ type: 'sick', start_date: '2026-10-30', end_date: '2026-11-02' }])
    expect(context.today).toBe('2026-11-12')
  })

  it('starts at the earliest attendance or the profile\'s creation, never before joined_on', async () => {
    const { userId } = await setup()
    const since = () => run((sql) => monthContext(sql, userId, '2026-11', at('01:00', '2026-11-12')).since)
    const created = await run((sql) => sql.exec<{ created_at: string }>('SELECT created_at FROM employees WHERE user_id = ?', userId).one().created_at)
    expect(await since()).toBe(localTime(new Date(created), 'Asia/Jakarta').date)
    await run((sql) => sql.exec("INSERT INTO attendance (user_id, date, check_in_at, late) VALUES (?, '2020-03-02', '2020-03-02T01:00:00.000Z', 0)", userId))
    expect(await since()).toBe('2020-03-02')
    // Joined long before the first attendance: still counted from the attendance. Joined after it: counted from joining.
    await run((sql) => sql.exec("UPDATE employees SET joined_on = '2019-01-01' WHERE user_id = ?", userId))
    expect(await since()).toBe('2020-03-02')
    await run((sql) => sql.exec("UPDATE employees SET joined_on = '2020-06-01' WHERE user_id = ?", userId))
    expect(await since()).toBe('2020-06-01')
  })

  it('serves the signed-in employee through the route, refuses a bad month, and gives an admin no start date', async () => {
    const { admin, alice } = await setup()
    const response = await call('/api/attendance/calendar?month=2026-11', { cookie: alice })
    expect(response.status).toBe(200)
    expect(await response.json<MonthContext>()).toMatchObject({ month: '2026-11', holidays: [], leave: [] })
    for (const month of ['', '2026-13', '2026-1', 'x']) expect((await call(`/api/attendance/calendar?month=${month}`, { cookie: alice })).status).toBe(400)
    expect(await (await call('/api/attendance/calendar?month=2026-11', { cookie: admin })).json<MonthContext>()).toMatchObject({ since: null })
    expect((await call('/api/attendance/calendar?month=2026-11')).status).toBe(401)
  })
})
