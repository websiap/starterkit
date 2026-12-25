import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AttendanceRecord, Position } from '@/features/attendance/contract'
import { formatMinutes, isDayOff, minutesSince, shiftDate, workHours } from '@/features/attendance/hours'
import { checkIn, checkOut } from '@/features/attendance/server'
import type { Failure } from '@/features/common/contract'
import type { Employee } from '@/features/employees/contract'
import type { Holiday } from '@/features/holidays/contract'
import type { ListPage } from '@/features/list/contract'
import type { Location } from '@/features/locations/contract'
import type { Shift } from '@/features/shifts/contract'
import type { Requested } from '@/features/review/contract'
import { PASSWORD, bootstrapAdmin, call } from './test-helpers'

const CENTER = { latitude: -6.2, longitude: 106.816666 }
const near: Position = { ...CENTER, accuracy: 10 }
// Jakarta is UTC+7: 01:00Z is 08:00. 2026-11-09 is a Monday, 2026-11-08 a Sunday.
const at = (time: string, day = '2026-11-09') => new Date(`${day}T${time}:00Z`)
const hm = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

const day = { start_time: '07:45', end_time: '16:15' }
const night = { start_time: '20:00', end_time: '04:00' }

describe('workHours', () => {
  it('counts late, early, and overtime on a work day', () => {
    expect(workHours({ shift: day, dayOff: false, inMinutes: hm('07:50'), outMinutes: hm('16:00') })).toEqual({ late_min: 5, early_min: 15, overtime_min: 0 })
    expect(workHours({ shift: day, dayOff: false, inMinutes: hm('07:30'), outMinutes: hm('17:45') })).toEqual({ late_min: 0, early_min: 0, overtime_min: 90 })
    expect(workHours({ shift: day, dayOff: false, inMinutes: hm('08:00'), outMinutes: null })).toEqual({ late_min: 15, early_min: 0, overtime_min: 0 })
  })

  it('handles a shift that ends after midnight', () => {
    // Longshift 20:00–04:00: in 20:05, out 04:30 the next morning.
    expect(workHours({ shift: night, dayOff: false, inMinutes: hm('20:05'), outMinutes: 1440 + hm('04:30') })).toEqual({ late_min: 5, early_min: 0, overtime_min: 30 })
    expect(workHours({ shift: night, dayOff: false, inMinutes: hm('20:00'), outMinutes: 1440 + hm('03:00') })).toEqual({ late_min: 0, early_min: 60, overtime_min: 0 })
    // The old app's special case: 16:15–23:00 shift, out at 05:00 the next day is 6 hours of overtime, not 18 hours early.
    expect(workHours({ shift: { start_time: '16:15', end_time: '23:00' }, dayOff: false, inMinutes: hm('16:15'), outMinutes: 1440 + hm('05:00') })).toEqual({ late_min: 0, early_min: 0, overtime_min: 360 })
  })

  it('counts a whole stay as overtime on a day off and never late', () => {
    expect(workHours({ shift: day, dayOff: true, inMinutes: hm('09:00'), outMinutes: hm('13:30') })).toEqual({ late_min: 0, early_min: 0, overtime_min: 270 })
    expect(workHours({ shift: null, dayOff: true, inMinutes: hm('09:00'), outMinutes: hm('10:00') }).overtime_min).toBe(60)
    expect(workHours({ shift: day, dayOff: true, inMinutes: hm('09:00'), outMinutes: null })).toEqual({ late_min: 0, early_min: 0, overtime_min: 0 })
  })

  it('dates a check-in by the day its shift begins, on both sides of midnight', () => {
    const dateOf = (time: string, start_time: string, end_time: string) => shiftDate('2026-11-09', hm(time), { start_time, end_time })
    // A shift from midnight: the evening before is early for the next day's.
    expect(dateOf('23:50', '00:00', '08:00')).toBe('2026-11-10')
    expect(dateOf('20:00', '00:00', '08:00')).toBe('2026-11-10')
    expect(dateOf('19:59', '00:00', '08:00')).toBe('2026-11-09')
    expect(dateOf('00:05', '00:00', '08:00')).toBe('2026-11-09')
    expect(dateOf('08:30', '00:00', '08:00')).toBe('2026-11-09')
    expect(dateOf('23:30', '01:00', '04:00')).toBe('2026-11-10')
    // No other shift changes: a morning shift, one still running in the evening, and one that ends at or after midnight.
    expect(dateOf('23:50', '08:00', '16:00')).toBe('2026-11-09')
    expect(dateOf('23:50', '01:00', '23:55')).toBe('2026-11-09')
    expect(dateOf('15:50', '16:00', '00:00')).toBe('2026-11-09')
    expect(dateOf('21:50', '22:00', '06:00')).toBe('2026-11-09')
    expect(dateOf('00:20', '22:00', '06:00')).toBe('2026-11-08')
    expect(shiftDate('2026-12-31', hm('23:50'), { start_time: '00:00', end_time: '08:00' })).toBe('2027-01-01')
    expect(shiftDate('2026-11-09', hm('23:50'), null)).toBe('2026-11-09')
  })

  it('has nothing to compare without a shift', () => {
    expect(workHours({ shift: null, dayOff: false, inMinutes: 600, outMinutes: 1000 })).toEqual({ late_min: 0, early_min: 0, overtime_min: 0 })
  })

  it('knows Sundays, holidays, and the timeline helpers', () => {
    expect(isDayOff('2026-11-08', false)).toBe(true)
    expect(isDayOff('2026-11-09', false)).toBe(false)
    expect(isDayOff('2026-11-09', true)).toBe(true)
    expect(minutesSince('2026-11-09', '2026-11-10', 30)).toBe(1470)
    expect(formatMinutes(0)).toBe('–')
    expect(formatMinutes(45)).toBe('45m')
    expect(formatMinutes(120)).toBe('2j')
    expect(formatMinutes(95)).toBe('1j 35m')
  })
})

async function post<T>(path: string, cookie: string, body: unknown) {
  const response = await call(path, { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  return response.json<T>()
}

async function setup() {
  const { cookie: admin } = await bootstrapAdmin()
  const shift = await post<Shift>('/api/admin/shifts', admin, { name: 'Pagi', start_time: '08:00', end_time: '16:00' })
  const location = await post<Location>('/api/admin/locations', admin, { name: 'Kantor', ...CENTER, radius_m: 100 })
  const employee = await post<Employee>('/api/admin/employees', admin, {
    username: 'alice', password: PASSWORD, name: 'Alice', position: '', phone: '', address: '', joined_on: null, shift_id: shift.id, base_salary: null, location_ids: [location.id],
  })
  return { admin, userId: employee.user_id }
}

const run = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
const ok = (result: AttendanceRecord | Requested | Failure) => { expect(result).not.toHaveProperty('requested'); expect(result).not.toHaveProperty('error'); return result as AttendanceRecord }
const minutesOf = (id: number) => run((sql) => sql.exec<{ late: number; late_min: number; early_min: number; overtime_min: number }>('SELECT late, late_min, early_min, overtime_min FROM attendance WHERE id = ?', id).one())

describe('holidays API', () => {
  it('lets an admin add, rename, and delete holidays, and refuses a second one on the same date', async () => {
    const { admin } = await setup()
    expect((await post<Holiday>('/api/admin/holidays', admin, { date: '2026-12-25', name: 'Natal' })).name).toBe('Natal')
    expect((await call('/api/admin/holidays', { method: 'POST', cookie: admin, body: { date: '2026-12-25', name: 'Lagi' } })).status).toBe(409)
    expect((await call('/api/admin/holidays', { method: 'POST', cookie: admin, body: { date: '2026-13-45', name: 'Salah' } })).status).toBe(400)
    expect((await call('/api/admin/holidays', { method: 'POST', cookie: admin, body: { date: '2026-12-26', name: '  ' } })).status).toBe(400)
    expect((await call('/api/admin/holidays/2026-12-25', { method: 'PUT', cookie: admin, body: { name: 'Hari Natal' } })).status).toBe(200)
    expect((await call('/api/admin/holidays/2026-12-31', { method: 'PUT', cookie: admin, body: { name: 'x' } })).status).toBe(404)
    const list = await (await call('/api/admin/holidays?q=natal', { cookie: admin })).json<ListPage<Holiday>>()
    expect(list.items.map((h) => h.name)).toEqual(['Hari Natal'])
    expect((await call('/api/admin/holidays/2026-12-25', { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call('/api/admin/holidays/2026-12-25', { method: 'DELETE', cookie: admin })).status).toBe(404)
    expect((await call('/api/admin/holidays/bad', { method: 'DELETE', cookie: admin })).status).toBe(400)
  })

  it('is closed to employees', async () => {
    await setup()
    const first = await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: PASSWORD } })
    expect(first.status).toBe(200)
    const cookie = first.headers.get('set-cookie')!.split(';')[0]!
    expect((await call('/api/admin/holidays', { cookie })).status).toBe(403)
  })
})

describe('minutes stored with attendance', () => {
  it('stores late minutes at check-in and early or overtime minutes at check-out', async () => {
    const { userId } = await setup()
    const early = ok(await run((sql) => checkIn(sql, userId, near, 'a.jpg', at('01:20'))))
    expect(await minutesOf(early.id)).toEqual({ late: 1, late_min: 20, early_min: 0, overtime_min: 0 })
    ok(await run((sql) => checkOut(sql, userId, near, 'b.jpg', at('10:30'))))
    expect(await minutesOf(early.id)).toEqual({ late: 1, late_min: 20, early_min: 0, overtime_min: 90 })
    const next = ok(await run((sql) => checkIn(sql, userId, near, 'a.jpg', at('01:00', '2026-11-10'))))
    ok(await run((sql) => checkOut(sql, userId, near, 'b.jpg', at('08:00', '2026-11-10'))))
    expect(await minutesOf(next.id)).toEqual({ late: 0, late_min: 0, early_min: 60, overtime_min: 0 })
  })

  it('is never late on a Sunday, and the whole stay is overtime', async () => {
    const { userId } = await setup()
    const record = ok(await run((sql) => checkIn(sql, userId, near, 'a.jpg', at('03:00', '2026-11-08'))))
    expect(record.late).toBe(false)
    ok(await run((sql) => checkOut(sql, userId, near, 'b.jpg', at('06:30', '2026-11-08'))))
    expect(await minutesOf(record.id)).toEqual({ late: 0, late_min: 0, early_min: 0, overtime_min: 210 })
  })

  it('treats a listed holiday like a Sunday, and the day shows on the home status', async () => {
    const { userId, admin } = await setup()
    await post('/api/admin/holidays', admin, { date: '2026-11-10', name: 'Hari Pahlawan' })
    const record = ok(await run((sql) => checkIn(sql, userId, near, 'a.jpg', at('03:00', '2026-11-10'))))
    expect(record.late).toBe(false)
    ok(await run((sql) => checkOut(sql, userId, near, 'b.jpg', at('05:00', '2026-11-10'))))
    expect((await minutesOf(record.id)).overtime_min).toBe(120)
    const { getToday } = await import('@/features/attendance/server')
    expect((await run((sql) => getToday(sql, userId, at('03:00', '2026-11-10')))).day_off).toBe('Hari Pahlawan')
    expect((await run((sql) => getToday(sql, userId, at('03:00', '2026-11-08')))).day_off).toBe('Hari Minggu')
    expect((await run((sql) => getToday(sql, userId, at('03:00', '2026-11-09')))).day_off).toBeNull()
  })
})
