import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { checkIn, checkOut } from '@/features/attendance/server'
import type { AttendanceRecord } from '@/features/attendance/contract'
import { updateEmployee } from '@/features/employees/server'
import type { ListPage } from '@/features/list/contract'
import type { AdminOvertime, OvertimeDetail, OvertimeRecord } from '@/features/overtime/contract'
import { correctOvertime, finishOvertime, startOvertime } from '@/features/overtime/server'
import type { Deletion, RecomputePreview, ReportDetail, ReportRow } from '@/features/reports/contract'
import { createCorrection, deleteManual, updateCorrection } from '@/features/reports/corrections'
import { monthRecap } from '@/features/reports/recap'
import { applyRecompute, previewRecompute } from '@/features/reports/recompute'
import { saveShift } from '@/features/shifts/server'
import { call } from './test-helpers'
import { near, saveSettings, setupTeam } from './team'

// What an admin does when the numbers for payroll are wrong: delete a row added by mistake, finish forgotten overtime, recompute
// after a late holiday, and add a row for a day on an earlier shift. Times below are Jakarta (UTC+7).

type Db = { storage: DurableObjectStorage; sql: SqlStorage }
const run = <T>(work: (db: Db) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => work({ storage, sql: storage.sql })) as Promise<T>
const at = (local: string) => new Date(`2026-11-${local}:00+07:00`)
const NOW = at('26T12:00')
const adminId = (sql: SqlStorage) => sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin'").one().id

/** The team on an 08:00–16:00 shift, employed since October. */
async function setup() {
  const team = await setupTeam()
  await run(({ sql }) => {
    sql.exec("UPDATE shifts SET start_time = '08:00', end_time = '16:00'")
    sql.exec("UPDATE employees SET created_at = '2026-10-01T00:00:00.000Z'")
  })
  return team
}
function work(sql: SqlStorage, userId: number, from: string, to: string) {
  const row = checkIn(sql, userId, near, `in-${userId}-${from}`, at(from)) as AttendanceRecord
  return checkOut(sql, userId, near, `out-${userId}-${from}`, at(to)) as AttendanceRecord & typeof row
}
const recapOf = (sql: SqlStorage, userId: number) => monthRecap(sql, '2026-11', NOW).rows.find((row) => row.user_id === userId)!

describe('deleting a row an admin added', () => {
  const body = (user_id: number) => ({ user_id, check_in: '2026-11-17T08:00', check_out: '2026-11-17T16:00', note: 'Lupa absen' })
  const remove = (cookie: string, id: number, note?: string) => call(`/api/admin/reports/${id}`, { method: 'DELETE', cookie, body: { note } })

  it('removes it with a reason that stays on record, and the day can be entered again', async () => {
    const { admin, alice, aliceId } = await setup()
    // The routes use the real clock, so the day is in the past for them too: written by the server function.
    const { id } = await run(({ storage, sql }) => createCorrection(storage, adminId(sql), body(aliceId), NOW)) as ReportDetail
    expect(await (await call(`/api/admin/reports/${id}`, { cookie: admin })).json()).toMatchObject({ manual: true })
    expect((await remove(admin, id)).status).toBe(400)
    expect((await remove(alice, id, 'x')).status).toBe(403)
    expect((await remove(admin, id, 'Salah pilih karyawan')).status).toBe(200)
    expect((await call(`/api/admin/reports/${id}`, { cookie: admin })).status).toBe(404)
    expect((await remove(admin, id, 'lagi')).status).toBe(404)
    const deleted = (query: string) => call(`/api/admin/reports/deleted?${query}`, { cookie: admin }).then((response) => response.json<Deletion[]>())
    expect(await deleted('from=2026-11-01&to=2026-11-30')).toMatchObject([{ name: 'alice', date: '2026-11-17', admin: 'owner', note: 'Salah pilih karyawan', check_in_at: at('17T08:00').toISOString(), check_out_at: at('17T16:00').toISOString() }])
    expect(await deleted('from=2026-11-18')).toEqual([])
    expect(await deleted(`employee=${aliceId + 1}`)).toEqual([])
    expect((await call('/api/admin/reports/deleted', { cookie: alice })).status).toBe(403)
    expect(await run(({ storage, sql }) => createCorrection(storage, adminId(sql), body(aliceId), NOW))).toMatchObject({ date: '2026-11-17', manual: true })
  })

  it('refuses the employee’s own attendance, also once corrected or checked out by them', async () => {
    const { admin, aliceId, bobId } = await setup()
    const [own, shared] = await run(({ storage, sql }) => {
      const owner = adminId(sql)
      const { id } = work(sql, aliceId, '17T08:00', '17T16:00')
      updateCorrection(storage, owner, id, { check_in: '2026-11-17T08:10', check_out: '2026-11-17T16:00', note: 'x' }, NOW)
      // An admin adds the check-in; the employee then checks out with a selfie.
      const added = createCorrection(storage, owner, { user_id: bobId, check_in: '2026-11-18T08:00', check_out: null, note: 'x' }, at('18T09:00')) as ReportDetail
      expect(added.manual).toBe(true)
      checkOut(sql, bobId, near, 'bob-out', at('18T16:00'))
      return [id, added.id]
    })
    for (const id of [own, shared]) expect((await remove(admin, id, 'x')).status).toBe(409)
    const rows = (await (await call('/api/admin/reports?from=2026-11-01&to=2026-11-30', { cookie: admin })).json<ListPage<ReportRow>>()).items
    expect(rows.map((row) => row.manual)).toEqual([false, false])
  })

  it('goes away with the account', async () => {
    const { aliceId } = await setup()
    const left = await run(({ storage, sql }) => {
      const { id } = createCorrection(storage, adminId(sql), body(aliceId), NOW) as ReportDetail
      deleteManual(storage, adminId(sql), id, 'x')
      sql.exec('DELETE FROM users WHERE id = ?', aliceId)
      return sql.exec<{ n: number }>('SELECT count(*) AS n FROM attendance_deletions').one().n
    })
    expect(left).toBe(0)
  })
})

describe('correcting incidental overtime', () => {
  const forgotten = async () => {
    const team = await setup()
    const id = await run(({ sql }) => (startOvertime(sql, team.aliceId, near, 'start', { instruction: 'Stok opname', detail: '' }, at('18T19:00')) as OvertimeRecord).id)
    return { ...team, id }
  }

  it('fills in a forgotten end, which the recap then counts', async () => {
    const { admin, aliceId, id } = await forgotten()
    expect(await run(({ sql }) => recapOf(sql, aliceId))).toMatchObject({ incidental_min: 0, incidental_open: 1 })
    const result = await run(({ storage, sql }) => correctOvertime(storage, adminId(sql), id, { start: '2026-11-18T19:00', end: '2026-11-18T21:30', note: 'Lupa selesai' }, NOW))
    expect(result).toMatchObject({ end_at: at('18T21:30').toISOString(), corrected: true, start_photo: true, end_photo: false,
      audit: [{ admin: 'owner', note: 'Lupa selesai', before_end: null, after_end: at('18T21:30').toISOString() }] })
    expect(await run(({ sql }) => recapOf(sql, aliceId))).toMatchObject({ incidental_min: 150, incidental_open: 0 })
    expect(await (await call(`/api/admin/overtime/${id}`, { cookie: admin })).json<OvertimeDetail>()).toMatchObject({ audit: [{ note: 'Lupa selesai' }] })
    expect((await (await call('/api/admin/overtime', { cookie: admin })).json<ListPage<AdminOvertime>>()).items[0]).toMatchObject({ corrected: true })
  })

  it('does not call a session forgotten while it can still be finished', async () => {
    const { aliceId } = await setup()
    const row = await run(({ sql }) => { startOvertime(sql, aliceId, near, 'start', { instruction: 'x', detail: '' }, at('26T09:00')); return recapOf(sql, aliceId) })
    expect(row).toMatchObject({ incidental_min: 0, incidental_open: 0 })
  })

  it('refuses impossible times, a taken date, reopening, and no change', async () => {
    const { aliceId, id } = await forgotten()
    const results = await run(({ storage, sql }) => {
      startOvertime(sql, aliceId, near, 's2', { instruction: 'x', detail: '' }, at('20T19:00')); finishOvertime(sql, aliceId, near, 'e2', at('20T20:00'))
      const correct = (start: string, end: string | null) => correctOvertime(storage, adminId(sql), id, { start: `2026-11-${start}`, end: end && `2026-11-${end}`, note: 'x' }, NOW)
      return [correct('18T19:00', '18T18:00'), correct('18T19:00', '19T19:01'), correct('26T11:00', '26T13:00'), correct('18T19:00', null), correct('20T17:00', '20T18:00'),
        correct('18T19:00', '18T21:00'), correct('18T19:00', null)].map((result) => 'error' in result ? result.status : 200)
    })
    expect(results).toEqual([422, 422, 422, 422, 409, 200, 422])
  })

  it('is for admins, and checks its input', async () => {
    const { admin, alice, id } = await forgotten()
    const put = (cookie: string, target: number, body: unknown) => call(`/api/admin/overtime/${target}`, { method: 'PUT', cookie, body })
    expect((await put(alice, id, {})).status).toBe(403)
    expect((await put(admin, id, { start: '2026-11-18T19:00', end: '2026-11-18T21:00' })).status).toBe(400)
    expect((await put(admin, id, { start: 'kemarin', end: null, note: 'x' })).status).toBe(400)
    expect((await put(admin, id + 9, { start: '2026-11-18T19:00', end: '2026-11-18T21:00', note: 'x' })).status).toBe(404)
  })
})

describe('recomputing a period', () => {
  const ZERO = { late: false, late_min: 0, early_min: 0, overtime_min: 0 }

  it('shows and then stores what a holiday entered afterwards changes, and nothing else', async () => {
    const { admin, alice, aliceId, bobId } = await setup()
    const { id } = await run(({ sql }) => {
      work(sql, bobId, '11T09:00', '11T17:00') // an ordinary late day, right as it is
      const row = work(sql, aliceId, '10T09:00', '10T16:00')
      sql.exec("INSERT INTO holidays (date, name) VALUES ('2026-11-10', 'Libur')")
      return row
    })
    const url = '/api/admin/reports/recompute'
    const preview = async () => (await call(`${url}?month=2026-11`, { cookie: admin })).json<RecomputePreview>()
    const change = { id, name: 'alice', date: '2026-11-10', before: { ...ZERO, late: true, late_min: 60 }, after: { ...ZERO, overtime_min: 420 } }
    expect(await preview()).toMatchObject({ from: '2026-11-01', to: '2026-11-30', changes: [change] })
    expect((await preview()).changes).toHaveLength(1) // looking changes nothing
    expect((await call(url, { method: 'POST', cookie: alice, body: { month: '2026-11' } })).status).toBe(403)
    expect((await call(url, { method: 'POST', cookie: admin, body: {} })).status).toBe(400)
    expect((await call(`${url}?month=2026-13`, { cookie: admin })).status).toBe(400)
    expect(await (await call(url, { method: 'POST', cookie: admin, body: { month: '2026-11' } })).json()).toEqual({ changed: 1 })
    expect((await preview()).changes).toEqual([])
    const row = await (await call(`/api/admin/reports/${id}`, { cookie: admin })).json<ReportDetail>()
    expect(row).toMatchObject({ late: false, late_min: 0, overtime_min: 420, check_in_at: at('10T09:00').toISOString(), audit: [{ admin: 'owner', note: expect.stringContaining('telat 1j') as string }] })
    expect(row.audit[0]).toMatchObject({ before_in: row.check_in_at, after_in: row.check_in_at })
    expect(await run(({ sql }) => recapOf(sql, aliceId))).toMatchObject({ late: 0, overtime_min: 420 })
  })

  it('goes back when the holiday is removed, and follows work days changed from an earlier date', async () => {
    const { aliceId, shiftId } = await setup()
    await run(({ storage, sql }) => {
      sql.exec("INSERT INTO holidays (date, name) VALUES ('2026-11-10', 'Libur')")
      work(sql, aliceId, '10T09:00', '10T16:00')
      work(sql, aliceId, '14T08:00', '14T16:00') // a Saturday
      sql.exec('DELETE FROM holidays')
      expect(saveShift(storage, { name: 'Pagi', start_time: '08:00', end_time: '16:00', work_days: '12345', work_days_from: '2026-11-01' }, shiftId, NOW)).toMatchObject({ work_days: '12345' })
      expect(previewRecompute(sql, '2026-11', NOW).changes.map(({ date, after }) => ({ date, after }))).toEqual([
        { date: '2026-11-10', after: { ...ZERO, late: true, late_min: 60 } }, { date: '2026-11-14', after: { ...ZERO, overtime_min: 480 } }])
      expect(applyRecompute(storage, adminId(sql), '2026-11', NOW)).toEqual({ changed: 2 })
      expect(applyRecompute(storage, adminId(sql), '2026-11', NOW)).toEqual({ changed: 0 })
    })
  })

  it('leaves alone a tolerance or shift hours changed since, and rows that do not know their hours', async () => {
    const { admin, aliceId, bobId } = await setup()
    const { id, unknown } = await run(({ sql }) => ({ id: work(sql, aliceId, '10T08:30', '10T16:00').id, unknown: work(sql, bobId, '10T09:00', '10T17:00').id }))
    expect((await saveSettings(admin, { late_tolerance_min: 45 })).status).toBe(200)
    await run(({ sql }) => {
      sql.exec("UPDATE shifts SET start_time = '10:00', end_time = '18:00'")
      sql.exec('UPDATE attendance SET shift_start = NULL, shift_end = NULL, late_min = 0, overtime_min = 0 WHERE id = ?', unknown)
      expect(previewRecompute(sql, '2026-11', NOW).changes).toEqual([])
      // On a day off the hours do not matter.
      sql.exec("INSERT INTO holidays (date, name) VALUES ('2026-11-10', 'Libur')")
      expect(previewRecompute(sql, '2026-11', NOW).changes.map((change) => [change.id, change.after.overtime_min])).toEqual([[id, 450], [unknown, 480]])
    })
  })
})

describe('a row for a day on an earlier shift', () => {
  const shift = (sql: SqlStorage, name: string, start: string, end: string) => sql.exec<{ id: number }>('INSERT INTO shifts (name, start_time, end_time) VALUES (?, ?, ?) RETURNING id', name, start, end).one().id
  const move = (storage: DurableObjectStorage, userId: number, shiftId: number | null, now: Date) =>
    updateEmployee(storage, storage.sql.exec<{ id: number }>('SELECT id FROM employees WHERE user_id = ?', userId).one().id, { name: 'alice', position: '', phone: '', address: '', joined_on: null, base_salary: null, location_ids: [], shift_id: shiftId }, now)
  const add = (storage: DurableObjectStorage, userId: number, from: string, to: string) =>
    createCorrection(storage, adminId(storage.sql), { user_id: userId, check_in: `2026-11-${from}`, check_out: `2026-11-${to}`, note: 'x' }, NOW) as ReportDetail

  it('uses the hours of the shift worked then, through several moves', async () => {
    const { aliceId } = await setup()
    await run(({ storage, sql }) => {
      move(storage, aliceId, shift(sql, 'Siang', '14:00', '22:00'), at('16T12:00'))
      move(storage, aliceId, shift(sql, 'Sore', '12:00', '20:00'), at('20T12:00'))
      expect(add(storage, aliceId, '12T08:30', '12T16:00')).toMatchObject({ late: true, late_min: 30, early_min: 0, overtime_min: 0 })
      expect(add(storage, aliceId, '17T14:00', '17T21:00')).toMatchObject({ late: false, early_min: 60 })
      expect(add(storage, aliceId, '20T12:00', '20T21:00')).toMatchObject({ late: false, early_min: 0, overtime_min: 60 })
    })
  })

  it('keeps the first shift when someone is moved twice on one day', async () => {
    const { aliceId } = await setup()
    await run(({ storage, sql }) => {
      move(storage, aliceId, shift(sql, 'Salah', '01:00', '09:00'), at('20T12:00'))
      move(storage, aliceId, shift(sql, 'Siang', '14:00', '22:00'), at('20T12:05'))
      expect(add(storage, aliceId, '19T08:00', '19T16:00')).toMatchObject({ late: false, early_min: 0, overtime_min: 0 })
    })
  })

  it('dates a punch around a move from nights to mornings by the shift it belongs to', async () => {
    const { aliceId, shiftId } = await setup()
    await run(({ storage, sql }) => {
      move(storage, aliceId, shift(sql, 'Malam', '22:00', '07:30'), at('10T12:00'))
      move(storage, aliceId, shiftId, at('20T12:00'))
      // 01:00 on the 20th is three hours late for the night of the 19th; 07:10 is early for the morning of the 20th.
      expect(add(storage, aliceId, '20T01:00', '20T07:30')).toMatchObject({ date: '2026-11-19', late_min: 180, early_min: 0 })
      expect(add(storage, aliceId, '20T07:10', '20T16:00')).toMatchObject({ date: '2026-11-20', late: false, early_min: 0 })
    })
  })
})
