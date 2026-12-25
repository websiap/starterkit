import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AttendanceRow, MonthContext } from '@/features/attendance/contract'
import { listMyAttendance, monthContext } from '@/features/attendance/server'
import { monthDays, summarize } from '@/features/attendance/month'
import type { MonthRecap, RecapRow } from '@/features/reports/contract'
import { monthRecap, recapCsv } from '@/features/reports/recap'
import { call } from './test-helpers'
import { addEmployee, saveSettings, setupTeam } from './team'

const run = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
// November 2026: Sundays are the 1st, 8th, 15th, 22nd, and 29th. Thursday the 12th, 12:00 WIB.
const NOW = new Date('2026-11-12T05:00:00Z')

type Day = { late?: number; lateMin?: number; early?: number; overtime?: number; out?: boolean }
const attend = (sql: SqlStorage, userId: number, date: string, { late = 0, lateMin = 0, early = 0, overtime = 0, out = true }: Day = {}) =>
  sql.exec('INSERT INTO attendance (user_id, date, check_in_at, check_out_at, late, late_min, early_min, overtime_min) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    userId, date, `${date}T01:00:00.000Z`, out ? `${date}T10:00:00.000Z` : null, late, lateMin, early, overtime)
const leave = (sql: SqlStorage, userId: number, type: string, from: string, to: string, status = 'approved') =>
  sql.exec('INSERT INTO leave_requests (user_id, type, start_date, end_date, reason, status) VALUES (?, ?, ?, ?, ?, ?)', userId, type, from, to, 'x', status)

/** Alice's November up to the 12th, with every kind of day. Everyone was hired in October. */
async function seeded() {
  const team = await setupTeam()
  await run((sql) => {
    sql.exec(`UPDATE employees SET created_at = '2026-10-01T00:00:00.000Z'`)
    sql.exec(`INSERT INTO holidays (date, name) VALUES ('2026-11-10', 'Hari Pahlawan')`)
    attend(sql, team.aliceId, '2026-10-30', { late: 1, lateMin: 99 }) // another month
    attend(sql, team.aliceId, '2026-11-02', { lateMin: 10 }) // within the tolerance: not late
    attend(sql, team.aliceId, '2026-11-03', { late: 1, lateMin: 30, early: 15 })
    attend(sql, team.aliceId, '2026-11-04', { out: false }) // forgotten check-out
    attend(sql, team.aliceId, '2026-11-08', { overtime: 540 }) // a Sunday
    attend(sql, team.aliceId, '2026-11-09', { overtime: 45 })
    attend(sql, team.aliceId, '2026-11-12', { out: false }) // today, still in
    leave(sql, team.aliceId, 'sick', '2026-11-05', '2026-11-05')
    leave(sql, team.aliceId, 'annual', '2026-11-06', '2026-11-08') // the 8th is a Sunday she worked
    leave(sql, team.aliceId, 'special', '2026-11-11', '2026-11-11', 'pending')
    sql.exec(`INSERT INTO incidental_work (user_id, date, start_at, end_at) VALUES (?, '2026-11-03', '2026-11-03T12:00:00.000Z', '2026-11-03T13:30:00.000Z'), (?, '2026-11-04', '2026-11-04T12:00:00.000Z', NULL)`, team.aliceId, team.aliceId)
  })
  return team
}
const rowOf = (recap: MonthRecap, userId: number) => recap.rows.find((row) => row.user_id === userId) as RecapRow

describe('monthly recap', () => {
  it('counts each kind of day once', async () => {
    const { aliceId, bobId } = await seeded()
    const recap = await run((sql) => monthRecap(sql, '2026-11', NOW))
    expect(recap).toMatchObject({ month: '2026-11', today: '2026-11-12' })
    expect(rowOf(recap, aliceId)).toEqual({
      user_id: aliceId, username: 'alice', name: 'alice', position: '', active: true,
      work_days: 9, // the 2nd to the 12th without Sunday the 8th and the holiday on the 10th
      present: 6, present_day_off: 1, late: 1, late_min: 30, early_min: 15, no_check_out: 1,
      leave: { annual: 2, sick: 1, special: 0 }, missing: 1, overtime_min: 585, incidental_min: 90, incidental_open: 1,
    })
    // Nothing recorded at all: every past work day is missing, today is not.
    expect(rowOf(recap, bobId)).toMatchObject({ work_days: 8, present: 0, missing: 8 })
  })

  it('shows the same numbers as the employee’s own history page', async () => {
    const { aliceId } = await seeded()
    const [recap, summary] = await run((sql) => {
      const rows = listMyAttendance(sql, aliceId, '?q=2026-11&size=100').items as AttendanceRow[]
      return [rowOf(monthRecap(sql, '2026-11', NOW), aliceId), summarize(monthDays(monthContext(sql, aliceId, '2026-11', NOW), rows))] as const
    })
    expect(summary).toEqual({ present: recap.present, late: recap.late, overtime_min: recap.overtime_min, leave: recap.leave.annual + recap.leave.sick + recap.leave.special, missing: recap.missing })
  })

  it('starts a new employee on their first day, and ends a former one on their last', async () => {
    const team = await seeded()
    const carolId = await addEmployee(team.admin, team, 'carol')
    const daveId = await addEmployee(team.admin, team, 'dave')
    const recap = await run((sql) => {
      sql.exec(`UPDATE employees SET created_at = '2026-10-01T00:00:00.000Z', joined_on = '2026-11-09' WHERE user_id = ?`, carolId)
      sql.exec(`UPDATE employees SET created_at = '2026-10-01T00:00:00.000Z' WHERE user_id = ?`, daveId)
      sql.exec('UPDATE users SET active = 0 WHERE id IN (?, ?)', daveId, team.bobId)
      attend(sql, daveId, '2026-11-02'); attend(sql, daveId, '2026-11-04')
      return monthRecap(sql, '2026-11', NOW)
    })
    expect(rowOf(recap, carolId)).toMatchObject({ work_days: 2, missing: 2 }) // the 9th and 11th
    expect(rowOf(recap, daveId)).toMatchObject({ active: false, work_days: 3, present: 2, missing: 1 })
    expect(rowOf(recap, team.bobId)).toBeUndefined() // inactive, nothing this month
  })

  it('is served to admins only, defaults to the current month, and refuses a bad one', async () => {
    const { admin, alice } = await setupTeam()
    const now = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }).slice(0, 7)
    const recap = await (await call('/api/admin/recap', { cookie: admin })).json<MonthRecap>()
    expect(recap.month).toBe(now)
    expect(recap.rows.map((row) => row.name)).toEqual(['alice', 'bob'])
    for (const path of ['/api/admin/recap', '/api/admin/recap/export']) {
      expect((await call(`${path}?month=2026-13`, { cookie: admin })).status).toBe(400)
      expect((await call(path, { cookie: alice })).status).toBe(403)
      expect((await call(path)).status).toBe(401)
    }
    const file = await call('/api/admin/recap/export?month=2026-11', { cookie: admin })
    expect(file.headers.get('content-disposition')).toBe('attachment; filename="rekap-absensi_2026-11.csv"')
    expect([...new Uint8Array(await file.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  })

  it('follows the period end day, on both sides of the same numbers', async () => {
    const { admin, alice, aliceId } = await seeded()
    expect((await saveSettings(admin, { period_end_day: '4' })).status).toBe(200)
    // 5 October to 4 November: the 30th of October joins the 2nd, 3rd, and 4th of November.
    const [recap, open] = await run((sql) => [monthRecap(sql, '2026-11', NOW), monthRecap(sql, undefined, NOW)])
    expect(recap).toMatchObject({ month: '2026-11', from: '2026-10-05', to: '2026-11-04', current: '2026-12' })
    const row = rowOf(recap, aliceId)
    expect(row).toMatchObject({ present: 4, late: 2, late_min: 129, incidental_min: 90, leave: { annual: 0, sick: 0, special: 0 } })
    expect(open).toMatchObject({ month: '2026-12', from: '2026-11-05', to: '2026-12-04' })
    expect(rowOf(open, aliceId)).toMatchObject({ present: 3, leave: { annual: 2, sick: 1, special: 0 }, incidental_min: 0 })

    // The employee's own history page: the same request and the same count.
    const context = await (await call('/api/attendance/calendar?month=2026-11', { cookie: alice })).json<MonthContext>()
    expect(context).toMatchObject({ from: '2026-10-05', to: '2026-11-04' })
    const { items } = await (await call(`/api/attendance?from=${context.from}&to=${context.to}&size=100`, { cookie: alice })).json<{ items: AttendanceRow[] }>()
    const days = monthDays({ ...context, today: '2026-11-12' }, items)
    expect(summarize(days)).toEqual({ present: row.present, late: row.late, overtime_min: row.overtime_min, leave: 0, missing: row.missing })
    expect((await call('/api/admin/recap/export?month=2026-11', { cookie: admin })).headers.get('content-disposition')).toBe('attachment; filename="rekap-absensi_2026-10-05_2026-11-04.csv"')
  })

  it('writes one CSV line per employee', async () => {
    const { aliceId } = await seeded()
    const lines = recapCsv(await run((sql) => { sql.exec(`UPDATE employees SET name = '=1+1' WHERE user_id = ?`, aliceId); return monthRecap(sql, '2026-11', NOW) })).trimEnd().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]!.split(',')).toHaveLength(18)
    expect(lines[1]).toBe(`alice,'=1+1,,Aktif,9,6,1,1,30,15,1,2,1,0,1,585,90,1`)
  })

  it('reads only the month, not the whole history', async () => {
    const { aliceId } = await seeded()
    const read = await run((sql) => {
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 2999)
        INSERT INTO attendance (user_id, date, check_in_at, late) SELECT ?, date('2010-01-01', '+' || i || ' days'), '2010-01-01T01:00:00.000Z', 0 FROM n`, aliceId)
      const cursors: { rowsRead: number }[] = []
      monthRecap({ exec: (query: string, ...params: SqlStorageValue[]) => { const cursor = sql.exec(query, ...params); cursors.push(cursor); return cursor } } as SqlStorage, '2026-11', NOW)
      return cursors.reduce((sum, cursor) => sum + cursor.rowsRead, 0)
    })
    expect(read).toBeLessThan(100)
  })
})
