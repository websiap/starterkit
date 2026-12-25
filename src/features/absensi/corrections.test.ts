import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AttendanceRecord, TodayStatus } from '@/features/attendance/contract'
import type { ListPage } from '@/features/list/contract'
import { createCorrection } from '@/features/reports/corrections'
import type { ReportDetail, ReportRow } from '@/features/reports/contract'
import { getDashboard } from '@/features/reports/server'
import { utcToLocalInput } from '@/features/common/time'
import { call, jpegDataUrl } from './test-helpers'
import { addEmployee, near, punch, saveSettings, setupTeam } from './team'

/** A local date `daysAgo` days back, in the app's default timezone (Jakarta). */
const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
/** Like `day`, moved further back past a Sunday: a Sunday is a day off and never late, so lateness tests need a workday. */
const workday = (daysAgo: number): string => (new Date(`${day(daysAgo)}T00:00:00Z`).getUTCDay() === 0 ? workday(daysAgo + 1) : day(daysAgo))
const create = (cookie: string, body: Record<string, unknown>) => call('/api/admin/reports', { method: 'POST', cookie, body })
const correct = (cookie: string, id: number, body: Record<string, unknown>) => call(`/api/admin/reports/${id}`, { method: 'PUT', cookie, body })
const detail = async (cookie: string, id: number) => (await call(`/api/admin/reports/${id}`, { cookie })).json<ReportDetail>()

describe('adding a row for a day with no attendance', () => {
  it('creates it from wall-clock times, computes lateness, and records who did it and why', async () => {
    const { admin, aliceId } = await setupTeam()
    const date = workday(2)
    const response = await create(admin, { user_id: aliceId, check_in: `${date}T08:00`, check_out: `${date}T16:30`, note: 'Lupa check-in, dikonfirmasi atasan' })
    expect(response.status).toBe(201)
    const row = await response.json<ReportDetail>()
    expect(row).toMatchObject({
      date, late: true, // the shift starts at 00:00, so 08:00 is late
      check_in_at: new Date(`${date}T08:00:00+07:00`).toISOString(), check_out_at: new Date(`${date}T16:30:00+07:00`).toISOString(),
      check_in_lat: null, check_in_lng: null, check_in_photo: false, check_out_photo: false, location: null, check_in_distance_m: null,
      corrected_by: 'owner', corrected_at: expect.any(String),
      audit: [{ admin: 'owner', note: 'Lupa check-in, dikonfirmasi atasan', before_in: null, before_out: null, after_out: new Date(`${date}T16:30:00+07:00`).toISOString() }],
    })
    const listed = (await (await call(`/api/admin/reports?employee=${aliceId}`, { cookie: admin })).json<ListPage<ReportRow>>()).items
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ corrected: true, check_in_photo: false, location_name: null })
  })

  it('accepts a row without a check-out, and is on time when it is within the tolerance', async () => {
    const { admin, aliceId } = await setupTeam()
    const row = await (await create(admin, { user_id: aliceId, check_in: `${day(1)}T00:10`, check_out: null, note: 'Mesin rusak' })).json<ReportDetail>()
    expect(row).toMatchObject({ late: false, check_out_at: null })
  })

  it('uses the configured timezone', async () => {
    const { admin, aliceId } = await setupTeam()
    await saveSettings(admin, { late_tolerance_min: 15, timezone: 'Asia/Jayapura', allow_photo_upload: false, require_face: false })
    const row = await (await create(admin, { user_id: aliceId, check_in: `${day(2)}T08:00`, check_out: null, note: 'Zona WIT' })).json<ReportDetail>()
    expect(row.check_in_at).toBe(new Date(`${day(2)}T08:00:00+09:00`).toISOString())
  })

  it('refuses a second row for the same day, unknown or non-employee accounts, and bad times', async () => {
    const { admin, aliceId } = await setupTeam()
    const ok = { user_id: aliceId, check_in: `${day(3)}T08:00`, check_out: `${day(3)}T16:00`, note: 'Koreksi' }
    expect((await create(admin, ok)).status).toBe(201)
    expect((await create(admin, { ...ok, check_in: `${day(3)}T09:00` })).status).toBe(409)
    expect((await create(admin, { ...ok, user_id: 9999 })).status).toBe(404)
    expect((await create(admin, { ...ok, user_id: 1, check_in: `${day(4)}T08:00` })).status).toBe(404) // the admin has no employee profile
    const tomorrow = day(-1)
    const refused: [string, Record<string, unknown>, number][] = [
      ['future check-in', { check_in: `${tomorrow}T08:00`, check_out: null }, 422],
      ['future check-out', { check_in: `${day(5)}T08:00`, check_out: `${tomorrow}T08:00` }, 422],
      ['out before in', { check_in: `${day(5)}T16:00`, check_out: `${day(5)}T08:00` }, 422],
      ['out equals in', { check_in: `${day(5)}T08:00`, check_out: `${day(5)}T08:00` }, 422],
      ['more than a day', { check_in: `${day(6)}T08:00`, check_out: `${day(4)}T08:00` }, 422],
      ['bad format', { check_in: `${day(5)} 08:00`, check_out: null }, 400],
      ['impossible date', { check_in: '2026-13-45T08:00', check_out: null }, 400],
      ['impossible time', { check_in: `${day(5)}T25:00`, check_out: null }, 400],
      ['no reason', { check_in: `${day(5)}T08:00`, check_out: null, note: '  ' }, 400],
      ['reason too long', { check_in: `${day(5)}T08:00`, check_out: null, note: 'x'.repeat(501) }, 400],
      ['no user', { user_id: undefined, check_in: `${day(5)}T08:00`, check_out: null }, 400],
    ]
    for (const [label, body, status] of refused) expect((await create(admin, { ...ok, ...body })).status, label).toBe(status)
  })

  it('makes an employee present on the dashboard rather than on leave', async () => {
    const { admin, bob, bobId } = await setupTeam()
    const date = '2026-11-09'
    const leave = await call('/api/leave', { method: 'POST', cookie: bob, body: { type: 'sick', start_date: date, end_date: date, reason: 'Demam' } })
    await call(`/api/admin/leave/${(await leave.json<{ id: number }>()).id}`, { method: 'PUT', cookie: admin, body: { status: 'approved' } })
    const now = new Date(`${date}T04:00:00Z`) // 11:00 local
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      expect(getDashboard(state.storage.sql, now)).toMatchObject({ present: 0, on_leave: 1 })
      // The employee worked after all: the admin records it, and the day counts as attendance, not leave.
      expect(createCorrection(state.storage, 1, { user_id: bobId, check_in: `${date}T09:00`, check_out: null, note: 'Tetap masuk' }, now)).not.toHaveProperty('error')
      expect(getDashboard(state.storage.sql, now)).toMatchObject({ present: 1, late: 1, still_in: 1, on_leave: 0 })
    })
  })
})

describe('correcting an existing row', () => {
  /** alice punches in and out through the real endpoints (now), then the admin corrects it. */
  async function punched() {
    const team = await setupTeam()
    await punch('check-in', team.alice, { ...near, photo: jpegDataUrl() })
    const record = (await (await punch('check-out', team.alice, { ...near, photo: jpegDataUrl() })).json<AttendanceRecord>())
    return { ...team, record }
  }

  it('changes the times, recomputes lateness, and stacks audit entries newest first', async () => {
    const { admin, record } = await punched()
    const date = workday(2)
    const first = await (await correct(admin, record.id, { check_in: `${date}T08:00`, check_out: `${date}T17:00`, note: 'Salah hari' })).json<ReportDetail>()
    expect(first).toMatchObject({ date, late: true, check_out_at: new Date(`${date}T17:00:00+07:00`).toISOString(), corrected_by: 'owner' })
    expect(first.audit).toHaveLength(1)
    expect(first.audit[0]).toMatchObject({ note: 'Salah hari', before_in: record.check_in_at, before_out: record.check_out_at, after_in: first.check_in_at, after_out: first.check_out_at })
    // 00:05 is within the tolerance of a 00:00 shift start: on time again.
    const second = await (await correct(admin, record.id, { check_in: `${date}T00:05`, check_out: `${date}T17:00`, note: 'Jam masuk sebenarnya' })).json<ReportDetail>()
    expect(second.late).toBe(false)
    expect(second.audit.map((a) => a.note)).toEqual(['Jam masuk sebenarnya', 'Salah hari'])
    expect(second.audit[0]).toMatchObject({ before_in: first.check_in_at, after_in: second.check_in_at })
    expect(utcToLocalInput(second.check_in_at, 'Asia/Jakarta')).toBe(`${date}T00:05`)
  })

  it('keeps the original punch evidence (photos and fix) when only times change', async () => {
    const { admin, record } = await punched()
    const corrected = await (await correct(admin, record.id, { check_in: `${day(1)}T09:00`, check_out: `${day(1)}T17:00`, note: 'Koreksi jam' })).json<ReportDetail>()
    expect(corrected).toMatchObject({ check_in_photo: true, check_out_photo: true, check_in_lat: near.latitude })
    expect((await call(`/api/attendance/${record.id}/in`, { cookie: admin })).status).toBe(200)
  })

  /** Changes every shift's hours, as an admin editing the shift would. */
  const reshift = (start: string, end: string) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => { state.storage.sql.exec('UPDATE shifts SET start_time = ?, end_time = ?', start, end) })

  it('recomputes with the hours the row was recorded under, not the employee’s shift of today', async () => {
    const { admin, aliceId } = await setupTeam()
    await reshift('08:00', '17:00')
    const date = workday(2)
    const row = await (await create(admin, { user_id: aliceId, check_in: `${date}T08:00`, check_out: `${date}T17:00`, note: 'Lupa absen' })).json<ReportDetail>()
    await reshift('06:00', '14:00')
    const fixed = await (await correct(admin, row.id, { check_in: `${date}T08:00`, check_out: `${date}T17:05`, note: 'Pulang 17:05' })).json<ReportDetail>()
    expect(fixed).toMatchObject({ late: false, late_min: 0, early_min: 0, overtime_min: 5 })
  })

  it('files a row after midnight under the evening an overnight shift began, and keeps it there', async () => {
    const { admin, aliceId } = await setupTeam()
    await reshift('22:00', '06:00')
    const evening = day(3); const morning = day(2)
    const row = await (await create(admin, { user_id: aliceId, check_in: `${morning}T00:20`, check_out: `${morning}T06:00`, note: 'Lupa absen' })).json<ReportDetail>()
    expect(row.date).toBe(evening)
    expect((await (await correct(admin, row.id, { check_in: `${morning}T00:10`, check_out: `${morning}T06:00`, note: 'Jam masuk' })).json<ReportDetail>()).date).toBe(evening)
    expect((await (await correct(admin, row.id, { check_in: `${evening}T22:00`, check_out: `${morning}T06:00`, note: 'Jam masuk' })).json<ReportDetail>()).date).toBe(evening)
  })

  it('files a row just before a midnight shift under the next day, and can move one dated before that rule', async () => {
    const { admin, aliceId } = await setupTeam()
    await reshift('00:00', '08:00')
    const evening = day(4); const morning = day(3)
    const row = await (await create(admin, { user_id: aliceId, check_in: `${evening}T23:50`, check_out: `${morning}T08:00`, note: 'Lupa absen' })).json<ReportDetail>()
    expect(row).toMatchObject({ date: morning, late: false, late_min: 0 })
    // As version 0.2.0 stored it: under the evening. Moving the check-in to midnight dates it right.
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => { state.storage.sql.exec('UPDATE attendance SET date = ?, late = 1, late_min = 1430 WHERE id = ?', evening, row.id) })
    const fixed = await (await correct(admin, row.id, { check_in: `${morning}T00:00`, check_out: `${morning}T08:00`, note: 'Salah tanggal' })).json<ReportDetail>()
    expect(fixed).toMatchObject({ date: morning, late: false, late_min: 0 })
    // The same calendar day but another shift: dated anew.
    expect((await (await correct(admin, row.id, { check_in: `${evening}T23:50`, check_out: `${morning}T08:00`, note: 'x' })).json<ReportDetail>()).date).toBe(morning)
    expect((await (await correct(admin, row.id, { check_in: `${evening}T07:00`, check_out: `${evening}T08:00`, note: 'x' })).json<ReportDetail>()).date).toBe(evening)
  })

  it('reopens a row when the check-out is removed, dropping that punch’s fix and selfie', async () => {
    const { admin, alice, record } = await punched()
    const reopened = await (await correct(admin, record.id, { check_in: utcToLocalInput(record.check_in_at, 'Asia/Jakarta'), check_out: null, note: 'Check-out keliru' })).json<ReportDetail>()
    expect(reopened).toMatchObject({ check_out_at: null, check_out_lat: null, check_out_lng: null, check_out_photo: false, check_in_photo: true })
    expect(reopened.audit[0]).toMatchObject({ before_out: record.check_out_at, after_out: null })
    expect((await call(`/api/attendance/${record.id}/out`, { cookie: admin })).status).toBe(404)
    expect((await env.FILES.list()).objects).toHaveLength(1) // the check-in selfie; the dropped one is deleted from R2
    const today = await (await call('/api/attendance/today', { cookie: alice })).json<TodayStatus>()
    expect(today.record).toMatchObject({ id: record.id, check_out_at: null }) // the employee can check out again
  })

  it('refuses a no-op, a date another row already uses, unknown rows, and the same bad times as a new row', async () => {
    const { admin, aliceId, record } = await punched()
    const other = await (await create(admin, { user_id: aliceId, check_in: `${day(3)}T08:00`, check_out: `${day(3)}T16:00`, note: 'Hari lain' })).json<ReportDetail>()
    expect((await correct(admin, other.id, { check_in: `${day(3)}T08:00`, check_out: `${day(3)}T16:00`, note: 'Sama saja' })).status).toBe(422)
    expect((await correct(admin, record.id, { check_in: `${day(3)}T10:00`, check_out: null, note: 'Pindah ke hari terisi' })).status).toBe(409)
    expect((await correct(admin, 9999, { check_in: `${day(3)}T10:00`, check_out: null, note: 'x' })).status).toBe(404)
    expect((await correct(admin, other.id, { check_in: `${day(3)}T16:00`, check_out: `${day(3)}T08:00`, note: 'x' })).status).toBe(422)
    expect((await correct(admin, other.id, { check_in: `${day(-1)}T08:00`, check_out: null, note: 'x' })).status).toBe(422)
    expect((await correct(admin, other.id, { check_in: `${day(3)}T08:00`, check_out: null })).status).toBe(400)
    expect((await correct(admin, 'abc' as unknown as number, { check_in: `${day(3)}T08:00`, check_out: null, note: 'x' })).status).toBe(400)
    expect((await detail(admin, other.id)).audit).toHaveLength(1) // refused attempts left no audit entry
  })

  it('is admin-only', async () => {
    const { alice, record } = await punched()
    const body = { check_in: `${day(2)}T08:00`, check_out: null, note: 'Curang' }
    expect((await correct(alice, record.id, body)).status).toBe(403)
    expect((await create(alice, { ...body, user_id: 2 })).status).toBe(403)
    expect((await call(`/api/admin/reports/${record.id}`, { method: 'PUT', body })).status).toBe(401)
  })

  it('works for an employee other than the one who is logged in', async () => {
    const team = await setupTeam()
    const carol = await addEmployee(team.admin, team, 'carol')
    const row = await (await create(team.admin, { user_id: carol, check_in: `${day(2)}T08:00`, check_out: `${day(2)}T16:00`, note: 'Atas nama carol' })).json<ReportDetail>()
    expect(row.employee.username).toBe('carol')
  })
})
