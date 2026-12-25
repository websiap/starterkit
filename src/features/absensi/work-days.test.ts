import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { checkIn, checkOut, getToday, monthContext } from '@/features/attendance/server'
import { weeklyDaysOff } from '@/features/attendance/month'
import type { Employee } from '@/features/employees/contract'
import { updateEmployee } from '@/features/employees/server'
import { createCorrection } from '@/features/reports/corrections'
import { monthRecap } from '@/features/reports/recap'
import { getDashboard } from '@/features/reports/server'
import type { Shift } from '@/features/shifts/contract'
import { workRuleOf } from '@/features/shifts/rules'
import { saveShift } from '@/features/shifts/server'
import { parseWorkDays, workDaysLabel, workDaysOn } from '@/features/shifts/work-days'
import { call } from './test-helpers'
import { near, post, setupTeam } from './team'

const run = <T>(fn: (storage: DurableObjectStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
/** November 2026: Saturdays are the 7th, 14th, 21st, and 28th; Sundays the day after. Noon in Jakarta. */
const noon = (day: string) => new Date(`${day}T05:00:00Z`)
const NOW = noon('2026-11-26')
const hours = { name: 'Pagi', start_time: '08:00', end_time: '16:00' }
/** The team's shift is 08:00–16:00, and everyone was hired in October. */
async function team() {
  const ids = await setupTeam()
  await run(({ sql }) => { sql.exec("UPDATE shifts SET start_time = '08:00', end_time = '16:00'"); sql.exec("UPDATE employees SET created_at = '2026-10-01T00:00:00.000Z'") })
  return ids
}
const recapOf = (storage: DurableObjectStorage, userId: number) => monthRecap(storage.sql, '2026-11', NOW).rows.find((row) => row.user_id === userId)!
const daysOff = (storage: DurableObjectStorage, userId: number) => monthContext(storage.sql, userId, '2026-11', NOW).days_off.map((date) => Number(date.slice(8)))

describe('the days of the week', () => {
  it('are put in week order, and refused when empty, repeated, or unknown', () => {
    expect(parseWorkDays('054321')).toBe('123450')
    for (const value of ['', '7', '11', '12 ', 12345, null, '01234560']) expect(parseWorkDays(value)).toBeNull()
  })

  it('are named as a range when three or more follow each other', () => {
    expect(['123456', '12345', '1234560', '135', '12', '560', '0', '1230'].map(workDaysLabel)).toEqual(['Sen–Sab', 'Sen–Jum', 'Setiap hari', 'Sen, Rab, Jum', 'Sen, Sel', 'Jum–Min', 'Min', 'Sen, Sel, Rab, Min'])
  })

  it('are looked up by date', () => {
    const rule = { current: '12345', past: [{ until: '2026-11-05', days: '123456' }, { until: '2026-11-10', days: '1' }] }
    expect(['2026-11-05', '2026-11-06', '2026-11-10', '2026-11-11'].map((date) => workDaysOn(rule, date))).toEqual(['123456', '1', '1', '12345'])
    expect(weeklyDaysOff({ current: '12345', past: [{ until: '2026-11-08', days: '123456' }] }, { from: '2026-11-01', to: '2026-11-15' })).toEqual(['2026-11-01', '2026-11-08', '2026-11-14', '2026-11-15'])
  })
})

describe('shift work days', () => {
  it('are saved with the shift, default to Monday to Saturday, and stay when left out', async () => {
    const { admin } = await setupTeam()
    expect((await post<Shift>('/api/admin/shifts', admin, hours)).work_days).toBe('123456')
    const shift = await post<Shift>('/api/admin/shifts', admin, { ...hours, work_days: '54321' })
    expect(shift.work_days).toBe('12345')
    const put = (body: object) => call(`/api/admin/shifts/${shift.id}`, { method: 'PUT', cookie: admin, body })
    expect(await (await put({ ...hours, name: 'Kantor' })).json()).toMatchObject({ name: 'Kantor', work_days: '12345' })
    for (const body of [{ work_days: '' }, { work_days: '8' }, { work_days: '1', work_days_from: '2026-02-30' }]) expect((await put({ ...hours, ...body })).status).toBe(400)
    expect((await put({ ...hours, work_days: '1', work_days_from: '2999-01-01' })).status).toBe(422)
    const { items } = await post<{ items: Shift[] }>('/api/admin/shifts/set', admin, { start_time: '07:00', names: ['A', 'B'], work_days: '1234560' })
    expect(items.map((item) => item.work_days)).toEqual(['1234560', '1234560'])
    expect((await call('/api/admin/shifts/set', { method: 'POST', cookie: admin, body: { start_time: '07:00', names: ['A', 'B'], work_days: '' } })).status).toBe(400)
  })

  it('decide what is late and what is overtime', async () => {
    const { aliceId } = await team()
    const day = (storage: DurableObjectStorage, date: string) => {
      checkIn(storage.sql, aliceId, near, 'a', new Date(`${date}T02:00:00Z`)) // 09:00, an hour late
      return checkOut(storage.sql, aliceId, near, 'b', new Date(`${date}T10:00:00Z`)) // 17:00, an hour after the end
    }
    const worked = { late: true, late_min: 60, overtime_min: 60 }; const off = { late: false, late_min: 0, overtime_min: 480 }
    await run((storage) => {
      storage.sql.exec("UPDATE shifts SET work_days = '12345'")
      expect(day(storage, '2026-11-07')).toMatchObject(off) // Saturday
      expect(getToday(storage.sql, aliceId, noon('2026-11-07'))).toMatchObject({ day_off: 'Hari Sabtu', record_day_off: true })
      storage.sql.exec("UPDATE shifts SET work_days = '1234560'")
      expect(day(storage, '2026-11-08')).toMatchObject(worked) // Sunday
      expect(getToday(storage.sql, aliceId, noon('2026-11-08'))).toMatchObject({ day_off: null, record_day_off: false })
      storage.sql.exec("INSERT INTO holidays (date, name) VALUES ('2026-11-10', 'Hari Pahlawan')")
      expect(day(storage, '2026-11-10')).toMatchObject(off) // a holiday is off for every shift
      storage.sql.exec("UPDATE shifts SET work_days = '12345'")
      const adminId = storage.sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin'").one().id
      expect(createCorrection(storage, adminId, { user_id: aliceId, check_in: '2026-11-14T09:00', check_out: '2026-11-14T17:00', note: 'x' }, NOW)).toMatchObject(off)
    })
  })

  it('decide who is missing on the dashboard', async () => {
    const { bobId } = await team()
    await run(({ sql }) => {
      sql.exec("UPDATE shifts SET work_days = '12345'")
      expect(getDashboard(sql, noon('2026-11-07'))).toMatchObject({ day_off: 'Hari Sabtu', off: 2, absent: 0 })
      sql.exec("INSERT INTO shifts (name, start_time, end_time, work_days) VALUES ('Toko', '09:00', '17:00', '1234560')")
      sql.exec("UPDATE employees SET shift_id = (SELECT id FROM shifts WHERE name = 'Toko') WHERE user_id = ?", bobId)
      expect(getDashboard(sql, noon('2026-11-08'))).toMatchObject({ day_off: null, off: 1, absent: 1, absent_list: [{ user_id: bobId }] })
    })
  })
})

describe('changing the work days', () => {
  it('applies from the given date, in the recap and the employee’s history alike', async () => {
    const { aliceId, shiftId } = await team()
    await run((storage) => {
      // The 1st to the 25th: 25 days without the Sundays 1, 8, 15, 22. Today, the 26th, is not counted yet.
      expect(recapOf(storage, aliceId)).toMatchObject({ work_days: 21, missing: 21 })
      saveShift(storage, { ...hours, work_days: '12345', work_days_from: '2026-11-10' }, shiftId, NOW)
      expect(daysOff(storage, aliceId)).toEqual([1, 8, 14, 15, 21, 22, 28, 29]) // Saturday the 7th was a work day
      expect(recapOf(storage, aliceId)).toMatchObject({ work_days: 19, missing: 19 })
      // The admin meant the whole month.
      saveShift(storage, { ...hours, work_days: '123456', work_days_from: '2026-11-10' }, shiftId, NOW)
      expect(recapOf(storage, aliceId)).toMatchObject({ work_days: 21 })
      saveShift(storage, { ...hours, work_days: '12345', work_days_from: '2026-11-01' }, shiftId, NOW)
      expect(recapOf(storage, aliceId)).toMatchObject({ work_days: 18, missing: 18 })
      expect(workRuleOf(storage.sql, aliceId)).toEqual({ current: '12345', past: [{ until: '2026-10-31', days: '123456' }] })
      // Without a date: from today.
      saveShift(storage, { ...hours, work_days: '1234560' }, shiftId, NOW)
      expect(daysOff(storage, aliceId)).toEqual([1, 7, 8, 14, 15, 21, 22])
      // Other changes leave the days alone.
      saveShift(storage, { ...hours, end_time: '17:00' }, shiftId, NOW)
      expect(workRuleOf(storage.sql, aliceId).past).toHaveLength(2)
    })
  })

  it('keeps the past of an employee who moves to another shift', async () => {
    const { admin, aliceId, bobId, shiftId } = await team()
    const store = await post<Shift>('/api/admin/shifts', admin, { ...hours, name: 'Toko', work_days: '123456' })
    const alice = (await (await call('/api/admin/employees?q=alice', { cookie: admin })).json<{ items: Employee[] }>()).items[0]!
    await run((storage) => {
      storage.sql.exec("UPDATE shifts SET work_days = '12345' WHERE id = ?", shiftId)
      const move = (shift_id: number, day: string) => updateEmployee(storage, alice.id, { ...alice, shift_id }, noon(day))
      expect(move(store.id, '2026-11-12')).toMatchObject({ shift_id: store.id })
      expect(daysOff(storage, aliceId)).toEqual([1, 7, 8, 15, 22, 29]) // Saturday the 7th stays off, the 14th is a work day
      // The new shift's days change from before she moved: her time on the old shift is not touched.
      saveShift(storage, { ...hours, name: 'Toko', work_days: '1234560', work_days_from: '2026-11-01' }, store.id, NOW)
      expect(daysOff(storage, aliceId)).toEqual([1, 7, 8])
      expect(daysOff(storage, bobId)).toEqual([1, 7, 8, 14, 15, 21, 22, 28, 29])
      // There and back on one day changes nothing.
      const before = workRuleOf(storage.sql, bobId)
      const bob = storage.sql.exec<{ id: number }>('SELECT id FROM employees WHERE user_id = ?', bobId).one().id
      updateEmployee(storage, bob, { ...alice, name: 'bob', shift_id: store.id }, NOW); updateEmployee(storage, bob, { ...alice, name: 'bob', shift_id: shiftId }, NOW)
      expect(daysOff(storage, bobId)).toEqual([1, 7, 8, 14, 15, 21, 22, 28, 29])
      expect(workRuleOf(storage.sql, bobId).current).toBe(before.current)
    })
  })

  it('moves by a day even when both shifts have the same days', async () => {
    const { admin, aliceId } = await team()
    const store = await post<Shift>('/api/admin/shifts', admin, { ...hours, name: 'Toko' })
    const alice = (await (await call('/api/admin/employees?q=alice', { cookie: admin })).json<{ items: Employee[] }>()).items[0]!
    await run((storage) => {
      updateEmployee(storage, alice.id, { ...alice, shift_id: store.id }, noon('2026-11-12'))
      saveShift(storage, { ...hours, work_days: '12345', work_days_from: '2026-11-01' }, store.id, NOW)
      expect(daysOff(storage, aliceId)).toEqual([1, 8, 14, 15, 21, 22, 28, 29]) // the 7th was on the old shift
    })
  })
})
