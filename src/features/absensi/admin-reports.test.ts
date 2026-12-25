import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Position } from '@/features/attendance/contract'
import { checkIn, checkOut, saveReport } from '@/features/attendance/server'
import type { ListPage } from '@/features/list/contract'
import { EXPORT_MAX_ROWS, type DashboardSummary, type ReportDetail, type ReportRow } from '@/features/reports/contract'
import { exportCsv, getDashboard } from '@/features/reports/server'
import type { Shift } from '@/features/shifts/contract'
import { call, PASSWORD } from './test-helpers'
import { addEmployee, near, post, saveSettings, setupTeam } from './team'

const PHOTO = 'attendance/test.jpg'
const here: Position = near
/** Jakarta is UTC+7: 03:00Z is 10:00 on the same date. The shift is all-day (starts 00:00), so 10:00 is late and 00:10 is on time. */
const at = (time: string, day: string) => new Date(`${day}T${time}:00Z`)
const run = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
const list = async (cookie: string, query = '') => (await call(`/api/admin/reports${query}`, { cookie })).json<ListPage<ReportRow>>()
const names = async (cookie: string, query = '') => (await list(cookie, query)).items.map((r) => `${r.username} ${r.date}`)

/** alice: three days (11-02 on time, 11-03 and 11-09 late, the last still open); bob: 11-03 late; carol: a second shift, 11-03 late. */
async function seeded() {
  const team = await setupTeam()
  const afternoon = await post<Shift>('/api/admin/shifts', team.admin, { name: 'Siang', start_time: '12:00', end_time: '20:00' })
  const carolId = await addEmployee(team.admin, team, 'carol')
  await call(`/api/admin/employees/${(await (await call('/api/admin/employees?q=carol', { cookie: team.admin })).json<ListPage<{ id: number }>>()).items[0]!.id}`, {
    method: 'PUT', cookie: team.admin, body: { name: 'carol', position: '', phone: '', address: '', joined_on: null, shift_id: afternoon.id, base_salary: null, location_ids: [team.locationId] },
  })
  await run((sql) => {
    checkIn(sql, team.aliceId, here, PHOTO, at('17:10', '2026-11-01')) // 2026-11-02 00:10 local: on time
    checkOut(sql, team.aliceId, here, PHOTO, at('09:00', '2026-11-02'))
    checkIn(sql, team.aliceId, here, PHOTO, at('03:00', '2026-11-03'))
    checkOut(sql, team.aliceId, here, PHOTO, at('10:00', '2026-11-03'))
    checkIn(sql, team.aliceId, here, PHOTO, at('03:00', '2026-11-09'))
    checkIn(sql, team.bobId, here, PHOTO, at('04:00', '2026-11-03'))
    checkIn(sql, carolId, here, PHOTO, at('06:00', '2026-11-03')) // 13:00 local, a shift starting at 12:00: late
  })
  return { ...team, carolId, afternoon }
}

describe('dashboard', () => {
  it('splits active employees into present, on leave, and not here yet', async () => {
    const team = await setupTeam()
    const carol = await addEmployee(team.admin, team, 'carol')
    const dave = await addEmployee(team.admin, team, 'dave')
    await call(`/api/admin/users/${dave}`, { method: 'PUT', cookie: team.admin, body: { active: false } }) // inactive: not counted anywhere
    const day = '2026-11-09'
    // bob is on approved leave that day; carol has nothing; alice checks in late and is still in.
    const leave = await call('/api/leave', { method: 'POST', cookie: team.bob, body: { type: 'sick', start_date: day, end_date: day, reason: 'Demam' } })
    await call(`/api/admin/leave/${(await leave.json<{ id: number }>()).id}`, { method: 'PUT', cookie: team.admin, body: { status: 'approved' } })
    await call('/api/leave', { method: 'POST', cookie: team.bob, body: { type: 'annual', start_date: '2026-12-01', end_date: '2026-12-02', reason: 'Libur' } })
    await run((sql) => checkIn(sql, team.aliceId, here, PHOTO, at('03:00', day)))

    const summary = await run((sql) => getDashboard(sql, at('04:00', day)))
    expect(summary).toMatchObject({ date: day, timezone: 'Asia/Jakarta', total: 3, present: 1, late: 1, still_in: 1, on_leave: 1, absent: 1, pending_leave: 1 })
    expect(summary.absent_list).toEqual([{ user_id: carol, name: 'carol', shift: 'Pagi', start_time: '00:00' }])

    await run((sql) => checkOut(sql, team.aliceId, here, PHOTO, at('09:00', day)))
    expect((await run((sql) => getDashboard(sql, at('09:30', day)))).still_in).toBe(0)
    // The next day nobody is on leave and nobody has checked in.
    expect(await run((sql) => getDashboard(sql, at('04:00', '2026-11-10')))).toMatchObject({ present: 0, on_leave: 0, absent: 3 })
  })

  it('keeps a night shift present after midnight, until it checks out', async () => {
    const team = await setupTeam()
    await run((sql) => sql.exec("UPDATE shifts SET start_time = '22:00', end_time = '06:00'"))
    await run((sql) => checkIn(sql, team.aliceId, here, PHOTO, at('14:55', '2026-11-10'))) // Tuesday 21:55 local
    const evening = await run((sql) => getDashboard(sql, at('16:00', '2026-11-10')))
    expect(evening).toMatchObject({ date: '2026-11-10', from: '2026-11-10', to: '2026-11-10', present: 1, still_in: 1, absent: 1 })
    // Wednesday 01:00: bob, who did not come, is still missing from yesterday's shift.
    const night = await run((sql) => getDashboard(sql, at('18:00', '2026-11-10')))
    expect(night).toMatchObject({ date: '2026-11-11', from: '2026-11-10', to: '2026-11-11', present: 1, still_in: 1, absent: 1 })
    expect(night.absent_list.map((employee) => employee.name)).toEqual(['bob'])
    // 06:30: the shift is over, but alice has not checked out.
    expect(await run((sql) => getDashboard(sql, at('23:30', '2026-11-10')))).toMatchObject({ present: 1, still_in: 1 })
    await run((sql) => checkOut(sql, team.aliceId, here, PHOTO, at('23:40', '2026-11-10')))
    expect(await run((sql) => getDashboard(sql, at('23:45', '2026-11-10')))).toMatchObject({ present: 0, still_in: 0, absent: 2 })
  })

  it('counts a check-in in the evening before a 00:00 shift', async () => {
    const team = await setupTeam()
    await run((sql) => sql.exec("UPDATE shifts SET start_time = '00:00', end_time = '08:00'"))
    await run((sql) => checkIn(sql, team.aliceId, here, PHOTO, at('16:50', '2026-11-10'))) // Tuesday 23:50 local
    expect(await run((sql) => getDashboard(sql, at('16:55', '2026-11-10')))).toMatchObject({ date: '2026-11-10', from: '2026-11-10', to: '2026-11-11', present: 1, late: 0, absent: 1 })
  })

  it('calls nobody missing on a Sunday or a holiday', async () => {
    const team = await setupTeam()
    await run((sql) => sql.exec("INSERT INTO holidays (date, name) VALUES ('2026-11-10', 'Hari Pahlawan')"))
    await run((sql) => checkIn(sql, team.aliceId, here, PHOTO, at('03:00', '2026-11-08')))
    expect(await run((sql) => getDashboard(sql, at('04:00', '2026-11-08')))).toMatchObject({ day_off: 'Hari Minggu', total: 2, present: 1, off: 1, absent: 0, absent_list: [] })
    expect(await run((sql) => getDashboard(sql, at('04:00', '2026-11-10')))).toMatchObject({ day_off: 'Hari Pahlawan', present: 0, off: 2, absent: 0 })
    expect(await run((sql) => getDashboard(sql, at('04:00', '2026-11-11')))).toMatchObject({ day_off: null, off: 0, absent: 2 })
    // Monday 01:00 still belongs to Sunday's night shift, and Sunday 01:00 to Saturday's.
    await run((sql) => sql.exec("UPDATE shifts SET start_time = '22:00', end_time = '06:00'"))
    expect(await run((sql) => getDashboard(sql, at('18:00', '2026-11-15')))).toMatchObject({ day_off: null, off: 2, absent: 0 })
    expect(await run((sql) => getDashboard(sql, at('18:00', '2026-11-14')))).toMatchObject({ day_off: 'Hari Minggu', off: 0, absent: 2 })
  })

  it('is an admin endpoint', async () => {
    const { admin, alice } = await setupTeam()
    const response = await call('/api/admin/dashboard', { cookie: admin })
    expect(response.status).toBe(200)
    expect(await response.json<DashboardSummary>()).toMatchObject({ total: 2, pending_leave: 0 })
    expect((await call('/api/admin/dashboard', { cookie: alice })).status).toBe(403)
    expect((await call('/api/admin/dashboard')).status).toBe(401)
  })
})

describe('report list', () => {
  it('lists newest first with the employee, shift, location, and flags', async () => {
    const { admin } = await seeded()
    const all = await list(admin)
    expect(all.total).toBe(5)
    expect(all.items.map((r) => r.date)).toEqual(['2026-11-09', '2026-11-03', '2026-11-03', '2026-11-03', '2026-11-02'])
    const first = all.items.find((r) => r.date === '2026-11-09')!
    expect(first).toMatchObject({ name: 'alice', shift_name: 'Pagi', location_name: 'Kantor', late: true, check_out_at: null, check_in_photo: true, check_out_photo: false, report_start: false, corrected: false })
  })

  it('filters by date range, employee, shift, status, punch, and search, and ignores malformed filters', async () => {
    const { admin, aliceId, afternoon, shiftId } = await seeded()
    expect(await names(admin, '?from=2026-11-03&to=2026-11-03&sort=name')).toEqual(['alice 2026-11-03', 'bob 2026-11-03', 'carol 2026-11-03'])
    expect(await names(admin, '?from=2026-11-04')).toEqual(['alice 2026-11-09'])
    expect(await names(admin, '?to=2026-11-02')).toEqual(['alice 2026-11-02'])
    expect((await list(admin, `?employee=${aliceId}`)).total).toBe(3)
    expect(await names(admin, `?shift=${afternoon.id}`)).toEqual(['carol 2026-11-03'])
    expect((await list(admin, `?shift=${shiftId}`)).total).toBe(4)
    expect((await list(admin, `?shift=${shiftId},${afternoon.id}`)).total).toBe(5)
    expect((await list(admin, `?shift=${afternoon.id},x`)).total).toBe(1)
    expect(await names(admin, '?status=on_time')).toEqual(['alice 2026-11-02'])
    expect((await list(admin, '?status=late')).total).toBe(4)
    expect(await names(admin, '?punch=open&from=2026-11-04')).toEqual(['alice 2026-11-09'])
    expect((await list(admin, '?punch=done')).total).toBe(2)
    expect((await list(admin, '?q=bob')).total).toBe(1)
    expect((await list(admin, '?from=besok&to=2026-13-45&employee=abc&shift=-1')).total).toBe(5) // malformed values filter nothing
    expect((await list(admin, '?size=2&page=3&sort=date')).items.map((r) => r.date)).toEqual(['2026-11-09'])
  })

  it('keeps every report route admin-only', async () => {
    const { alice } = await seeded()
    for (const path of ['/api/admin/reports', '/api/admin/reports/1', '/api/admin/reports/export']) {
      expect((await call(path, { cookie: alice })).status).toBe(403)
      expect((await call(path)).status).toBe(401)
    }
  })
})

describe('report detail', () => {
  it('shows the employee, shift, location, distances, reports, and no audit entries yet', async () => {
    const { admin, aliceId } = await seeded()
    await run((sql) => saveReport(sql, aliceId, 'start', 'Mulai', 'report/a.jpg', at('03:30', '2026-11-09')))
    const row = (await list(admin, `?employee=${aliceId}&from=2026-11-09`)).items[0]!
    const detail = await (await call(`/api/admin/reports/${row.id}`, { cookie: admin })).json<ReportDetail>()
    expect(detail).toMatchObject({
      date: '2026-11-09', late: true, check_out_at: null, check_in_photo: true, check_out_photo: false, corrected_at: null, corrected_by: null, audit: [],
      employee: { name: 'alice', username: 'alice' }, shift: { name: 'Pagi', start_time: '00:00', end_time: '23:59' }, location: { name: 'Kantor', radius_m: 100 },
      reports: [{ kind: 'start', note: 'Mulai' }],
    })
    expect(detail.check_in_distance_m).toBeGreaterThan(45)
    expect(detail.check_in_distance_m).toBeLessThan(55)
    expect(detail.check_out_distance_m).toBeNull()
    expect((await call('/api/admin/reports/999', { cookie: admin })).status).toBe(404)
    expect((await call('/api/admin/reports/abc', { cookie: admin })).status).toBe(400)
  })
})

describe('CSV export', () => {
  it('downloads the filtered report with a header row, local times, and durations', async () => {
    const { admin } = await seeded()
    const response = await call('/api/admin/reports/export?from=2026-11-02&to=2026-11-03&sort=-date', { cookie: admin })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="absensi_2026-11-02_2026-11-03.csv"')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-export-truncated')).toBe('false')
    const text = await response.text()
    expect(text.startsWith('﻿')).toBe(true)
    const lines = text.slice(1).trimEnd().split('\r\n')
    expect(lines[0]).toBe('Tanggal,Username,Nama,Shift,Lokasi,Masuk,Pulang,Durasi (menit),Status,Dikoreksi,Laporan awal,Laporan akhir,Telat (menit),Pulang cepat (menit),Lembur (menit)')
    expect(lines.slice(1)).toEqual([ // oldest first, whatever sort the list asked for
      '2026-11-02,alice,alice,Pagi,Kantor,2026-11-02 00:10,2026-11-02 16:00,950,Tepat waktu,,,,10,479,0',
      '2026-11-03,alice,alice,Pagi,Kantor,2026-11-03 10:00,2026-11-03 17:00,420,Terlambat,,,,600,419,0',
      '2026-11-03,bob,bob,Pagi,Kantor,2026-11-03 11:00,,,Terlambat,,,,660,0,0',
      '2026-11-03,carol,carol,Siang,Kantor,2026-11-03 13:00,,,Terlambat,,,,60,0,0',
    ])
  })

  it('applies the same filters as the list and uses the app timezone', async () => {
    const { admin, aliceId } = await seeded()
    await saveSettings(admin, { late_tolerance_min: 15, timezone: 'Asia/Makassar', allow_photo_upload: false, require_face: false })
    const text = await (await call(`/api/admin/reports/export?employee=${aliceId}&status=on_time`, { cookie: admin })).text()
    expect(text.slice(1).trimEnd().split('\r\n')[1]).toBe('2026-11-02,alice,alice,Pagi,Kantor,2026-11-02 01:10,2026-11-02 17:00,950,Tepat waktu,,,,10,479,0') // UTC+8 now
  })

  it('defuses formulas and quotes awkward text in names and notes', async () => {
    const { admin, aliceId, bobId } = await seeded()
    await run((sql) => saveReport(sql, aliceId, 'start', 'Muat, "bongkar"\nlalu cek', 'report/a.jpg', at('03:30', '2026-11-09')))
    const employees = (await (await call('/api/admin/employees', { cookie: admin })).json<ListPage<{ id: number; user_id: number }>>()).items
    const bob = employees.find((e) => e.user_id === bobId)!
    await call(`/api/admin/employees/${bob.id}`, { method: 'PUT', cookie: admin, body: { name: '=HYPERLINK("http://evil","klik")', position: '', phone: '', address: '', joined_on: null, shift_id: null, base_salary: null, location_ids: [] } })
    const text = await (await call('/api/admin/reports/export', { cookie: admin })).text()
    expect(text).toContain(`"'=HYPERLINK(""http://evil"",""klik"")"`)
    expect(text).not.toMatch(/,=HYPERLINK/)
    expect(text).toContain('"Muat, ""bongkar""\nlalu cek"')
  })

  it('stops at the row cap and says so', async () => {
    const { admin, aliceId } = await seeded()
    await run((sql) => sql.exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
      INSERT INTO attendance (user_id, date, check_in_at, late) SELECT ?, date('2000-01-01', '+' || i || ' days'), '2000-01-01T01:00:00.000Z', 0 FROM n`, EXPORT_MAX_ROWS, aliceId))
    const response = await call('/api/admin/reports/export', { cookie: admin })
    expect(response.headers.get('x-export-truncated')).toBe('true')
    expect((await response.text()).trimEnd().split('\r\n')).toHaveLength(EXPORT_MAX_ROWS + 1)
    // Reading the whole report once costs a few rows per line, not a scan per 100 lines (the Free plan allows 5 million rows a day).
    const read = await run((sql) => {
      const cursors: { rowsRead: number }[] = []
      exportCsv({ exec: (query: string, ...params: SqlStorageValue[]) => { const cursor = sql.exec(query, ...params); cursors.push(cursor); return cursor } } as SqlStorage, '')
      return cursors.reduce((sum, cursor) => sum + cursor.rowsRead, 0)
    })
    expect(read).toBeLessThan(EXPORT_MAX_ROWS * 15)
    const small = await run((sql) => exportCsv(sql, '?employee=999'))
    expect(small.truncated).toBe(false)
    expect(PASSWORD).toBeTruthy()
  })
})
