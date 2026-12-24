import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { FACE_DESCRIPTOR_LENGTH } from '@/features/face/contract'
import { call, jpegDataUrl } from './test-helpers'
import { near, punch, setupTeam } from './team'

/** Yesterday's local date in the default timezone (Jakarta), so the correction below is never in the future. */
const yesterday = () => new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
const rows = (query: string, ...params: (string | number)[]) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{ n: number }>(query, ...params).one().n)

describe('deleting an employee account', () => {
  it('removes everything that belongs to it, and nothing that belongs to anyone else', async () => {
    const { admin, alice, bob, aliceId, bobId } = await setupTeam()
    const face = Array.from({ length: FACE_DESCRIPTOR_LENGTH }, (_, i) => Math.sin(i) * 0.1)
    for (const cookie of [alice, bob]) {
      await punch('check-in', cookie, { ...near, photo: jpegDataUrl() })
      await call('/api/attendance/report', { method: 'POST', cookie, body: { kind: 'start', note: 'Mulai', photo: jpegDataUrl() } })
      await call('/api/face', { method: 'POST', cookie, body: { descriptor: face } })
      await call('/api/leave', { method: 'POST', cookie, body: { type: 'sick', start_date: '2030-01-07', end_date: '2030-01-08', reason: 'Demam' } })
    }
    const attendanceId = await rows('SELECT id AS n FROM attendance WHERE user_id = ?', aliceId)
    await call(`/api/admin/reports/${attendanceId}`, { method: 'PUT', cookie: admin, body: { check_in: `${yesterday()}T08:00`, check_out: null, note: 'Koreksi' } })

    const mine = (table: string, column = 'user_id') => rows(`SELECT count(*) AS n FROM ${table} WHERE ${column} = ?`, aliceId)
    expect([await mine('employees'), await mine('attendance'), await mine('leave_requests'), await mine('face_profiles'), await mine('auth_sessions')]).toEqual([1, 1, 1, 1, 1])
    expect(await rows('SELECT count(*) AS n FROM work_reports WHERE attendance_id = ?', attendanceId)).toBe(1)
    expect(await rows('SELECT count(*) AS n FROM attendance_audit WHERE attendance_id = ?', attendanceId)).toBe(1)

    expect((await call(`/api/admin/users/${aliceId}`, { method: 'DELETE', cookie: admin })).status).toBe(200)

    expect([await mine('employees'), await mine('attendance'), await mine('leave_requests'), await mine('face_profiles'), await mine('auth_sessions')]).toEqual([0, 0, 0, 0, 0])
    expect(await rows('SELECT count(*) AS n FROM work_reports WHERE attendance_id = ?', attendanceId)).toBe(0)
    expect(await rows('SELECT count(*) AS n FROM attendance_audit WHERE attendance_id = ?', attendanceId)).toBe(0)
    expect(await rows('SELECT count(*) AS n FROM employee_locations')).toBe(1) // only bob's location link is left
    // bob is untouched
    const bobs = (table: string) => rows(`SELECT count(*) AS n FROM ${table} WHERE user_id = ?`, bobId)
    expect([await bobs('employees'), await bobs('attendance'), await bobs('leave_requests'), await bobs('face_profiles')]).toEqual([1, 1, 1, 1])
    expect(await rows('SELECT count(*) AS n FROM work_reports')).toBe(1)
    expect((await call('/api/attendance/today', { cookie: bob })).status).toBe(200)
    // Only bob's selfie and report photo are left in R2, and nothing waits to be deleted.
    expect((await env.FILES.list()).objects).toHaveLength(2)
    expect((await call(`/api/attendance/${await rows('SELECT id AS n FROM attendance')}/in`, { cookie: bob })).status).toBe(200)
    expect(await rows('SELECT count(*) AS n FROM photo_trash')).toBe(0)
  })

  it('deletes every kind of photo, more than one R2 call can take', async () => {
    const { admin, aliceId } = await setupTeam()
    await env.FILES.put('leave/a.jpg', 'x'); await env.FILES.put('overtime/a.jpg', 'x'); await env.FILES.put('overtime/b.jpg', 'x')
    await env.FILES.put('attendance/0.jpg', 'x'); await env.FILES.put('attendance/1199.jpg', 'x'); await env.FILES.put('attendance/other.jpg', 'x')
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage: { sql } }) => {
      sql.exec(`INSERT INTO leave_requests (user_id, type, start_date, end_date, reason, attachment) VALUES (?, 'sick', '2030-01-07', '2030-01-08', 'x', 'leave/a.jpg')`, aliceId)
      sql.exec(`INSERT INTO incidental_work (user_id, date, start_photo, end_photo) VALUES (?, '2026-01-01', 'overtime/a.jpg', 'overtime/b.jpg')`, aliceId)
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 1199)
        INSERT INTO attendance (user_id, date, check_in_at, late, check_in_photo) SELECT ?, date('2020-01-01', '+' || i || ' days'), '2020-01-01T01:00:00.000Z', 0, 'attendance/' || i || '.jpg' FROM n`, aliceId)
    })
    expect((await call(`/api/admin/users/${aliceId}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await env.FILES.list()).objects.map((object) => object.key)).toEqual(['attendance/other.jpg'])
    expect(await rows('SELECT count(*) AS n FROM photo_trash')).toBe(0)
  })
})
