import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AttendanceRecord, TodayStatus } from '@/features/attendance/contract'
import type { Employee } from '@/features/employees/contract'
import { FACE_DESCRIPTOR_LENGTH, FACE_MATCH_THRESHOLD, faceDistance, parseDescriptor, parseEnrollment } from '@/features/face/contract'
import type { ListPage } from '@/features/list/contract'
import type { ReportDetail } from '@/features/reports/contract'
import { call, jpegDataUrl } from './helpers'
import { near, punch, setupTeam } from './team'

/** A made-up descriptor (128 smooth numbers). Real ones come from the browser; the server only compares numbers. */
const face = (seed = 1) => Array.from({ length: FACE_DESCRIPTOR_LENGTH }, (_, i) => Math.sin(i * seed) * 0.15)
/** The same face moved `by` away: the Euclidean distance between the two is exactly `by`. */
const apart = (descriptor: number[], by: number) => descriptor.map((n, i) => (i === 0 ? n + by : n))
const files = async () => (await env.FILES.list({ prefix: 'attendance/' })).objects.length
const rows = () => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM attendance').one().n)
const enroll = (cookie: string, descriptor: unknown) => call('/api/face', { method: 'POST', cookie, body: { descriptor } })
const shoot = (kind: 'check-in' | 'check-out', cookie: string, descriptor?: unknown, extra: Record<string, unknown> = {}) =>
  punch(kind, cookie, { ...near, photo: jpegDataUrl(), ...(descriptor === undefined ? {} : { face: descriptor }), ...extra })
const settings = (cookie: string, require_face: boolean) =>
  call('/api/admin/settings', { method: 'PUT', cookie, body: { late_tolerance_min: 15, timezone: 'Asia/Jakarta', allow_photo_upload: false, require_face } })
const detail = async (cookie: string, id: number) => (await call(`/api/admin/reports/${id}`, { cookie })).json<ReportDetail>()

describe('descriptor helpers', () => {
  it('accepts exactly 128 sane numbers', () => {
    expect(parseDescriptor(face())).toEqual(face())
    for (const bad of [null, undefined, 'x', {}, [], face().slice(1), [...face(), 0], face().map(() => '0.1'), face().map((n, i) => (i === 3 ? null : n)), face().map((n, i) => (i === 3 ? 2.5 : n)), face().map((n, i) => (i === 3 ? -3 : n))]) {
      expect(parseDescriptor(bad)).toBeNull()
    }
    expect(parseDescriptor(JSON.parse(JSON.stringify(face().map((n, i) => (i === 0 ? Number.NaN : n)))))).toBeNull() // NaN becomes null in JSON
    expect(parseEnrollment({ descriptor: face() })).toEqual(face())
    expect(parseEnrollment(face())).toBeNull()
  })

  it('measures Euclidean distance', () => {
    expect(faceDistance(face(), face())).toBe(0)
    expect(faceDistance(face(), apart(face(), 0.3))).toBeCloseTo(0.3, 10)
    expect(faceDistance(face(1), face(2))).toBeGreaterThan(FACE_MATCH_THRESHOLD) // two different made-up faces are far apart
  })
})

describe('enrolling a face', () => {
  it('lets an employee register once, and shows it to them and to admins as a flag only', async () => {
    const { admin, alice, bob, aliceId } = await setupTeam()
    const response = await enroll(alice, face())
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ enrolled: true })
    expect((await (await call('/api/attendance/today', { cookie: alice })).json<TodayStatus>()).face).toEqual({ required: false, enrolled: true })
    expect((await (await call('/api/attendance/today', { cookie: bob })).json<TodayStatus>()).face).toEqual({ required: false, enrolled: false })
    const employees = (await (await call('/api/admin/employees', { cookie: admin })).json<ListPage<Employee>>()).items
    expect(employees.find((e) => e.user_id === aliceId)!.face_enrolled).toBe(true)
    expect(employees.find((e) => e.username === 'bob')!.face_enrolled).toBe(false)
    expect((await enroll(alice, face(2))).status).toBe(409) // a second registration needs an admin reset
  })

  it('refuses bad data, admins (no employee profile), and anonymous callers', async () => {
    const { admin, alice } = await setupTeam()
    for (const body of [undefined, 'x', face().slice(1), face().map(() => 'a'), face().map((n, i) => (i === 0 ? 9 : n))]) expect((await enroll(alice, body)).status).toBe(400)
    expect((await call('/api/face', { method: 'POST', cookie: alice, body: face() })).status).toBe(400) // not wrapped in { descriptor }
    expect((await enroll(admin, face())).status).toBe(403)
    expect((await call('/api/face', { method: 'POST', body: { descriptor: face() } })).status).toBe(401)
  })

  it('never puts a descriptor in any response', async () => {
    const { admin, alice, aliceId } = await setupTeam()
    await enroll(alice, face())
    await settings(admin, true)
    const record = await (await shoot('check-in', alice, face())).json<AttendanceRecord>()
    const seen = [
      await (await call('/api/admin/employees', { cookie: admin })).text(),
      await (await call('/api/attendance/today', { cookie: alice })).text(),
      await (await call('/api/attendance', { cookie: alice })).text(),
      await (await call(`/api/admin/reports/${record.id}`, { cookie: admin })).text(),
      await (await call('/api/admin/reports', { cookie: admin })).text(),
      await (await call('/api/admin/reports/export', { cookie: admin })).text(),
      JSON.stringify(record),
    ].join('\n')
    for (const n of [face()[7]!, face()[40]!, face()[100]!]) expect(seen).not.toContain(String(n).slice(0, 9))
    expect(seen).not.toMatch(/descriptor/i)
    expect(aliceId).toBeGreaterThan(0)
  })
})

describe('resetting a face (admin)', () => {
  it('forgets it so the employee can register again', async () => {
    const { admin, alice, aliceId } = await setupTeam()
    await enroll(alice, face(1))
    expect((await call(`/api/admin/face/${aliceId}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`/api/admin/face/${aliceId}`, { method: 'DELETE', cookie: admin })).status).toBe(404) // nothing left to reset
    expect((await enroll(alice, face(2))).status).toBe(201)
  })

  it('is admin-only and validates the id', async () => {
    const { alice, bob, aliceId, admin } = await setupTeam()
    await enroll(alice, face())
    expect((await call(`/api/admin/face/${aliceId}`, { method: 'DELETE', cookie: bob })).status).toBe(403)
    expect((await call(`/api/admin/face/${aliceId}`, { method: 'DELETE' })).status).toBe(401)
    expect((await call('/api/admin/face/abc', { method: 'DELETE', cookie: admin })).status).toBe(400)
    expect((await call('/api/admin/face/9999', { method: 'DELETE', cookie: admin })).status).toBe(404)
  })

  it('is deleted with the account', async () => {
    const { admin, alice, aliceId } = await setupTeam()
    await enroll(alice, face())
    await call(`/api/admin/users/${aliceId}`, { method: 'DELETE', cookie: admin })
    const left = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM face_profiles').one().n)
    expect(left).toBe(0)
  })
})

describe('the setting', () => {
  it('is off by default and changes what the home screen reports', async () => {
    const { admin, alice } = await setupTeam()
    const required = async () => (await (await call('/api/attendance/today', { cookie: alice })).json<TodayStatus>()).face.required
    expect(await required()).toBe(false)
    expect((await settings(admin, true)).status).toBe(200)
    expect(await required()).toBe(true)
  })

  it('must be a real boolean', async () => {
    const { admin } = await setupTeam()
    const valid = { late_tolerance_min: 15, timezone: 'Asia/Jakarta', allow_photo_upload: false }
    for (const require_face of ['yes', 1, null, undefined]) expect((await call('/api/admin/settings', { method: 'PUT', cookie: admin, body: { ...valid, require_face } })).status).toBe(400)
  })
})

describe('punching with face verification required', () => {
  async function required() {
    const team = await setupTeam()
    await settings(team.admin, true)
    return team
  }

  it('refuses an employee who has not registered a face, and keeps nothing', async () => {
    const { alice } = await required()
    const response = await shoot('check-in', alice, face())
    expect(response.status).toBe(403)
    expect((await response.json<{ error: string }>()).error).toMatch(/belum terdaftar/)
    expect(await files()).toBe(0)
    expect(await rows()).toBe(0)
  })

  it('needs a valid descriptor', async () => {
    const { alice } = await required()
    await enroll(alice, face())
    for (const descriptor of [undefined, null, 'x', face().slice(1), face().map(() => 'a')]) expect((await shoot('check-in', alice, descriptor)).status).toBe(400)
    expect(await files()).toBe(0)
  })

  it('accepts the same face and records how close it was', async () => {
    const { admin, alice } = await required()
    await enroll(alice, face())
    const response = await shoot('check-in', alice, face())
    expect(response.status).toBe(201)
    expect((await detail(admin, (await response.json<AttendanceRecord>()).id)).check_in_face).toBe(0)
  })

  it('accepts a face just inside the threshold and refuses one just outside, leaving no file', async () => {
    const { admin, alice } = await required()
    await enroll(alice, face())
    expect(FACE_MATCH_THRESHOLD).toBe(0.55)
    expect((await shoot('check-in', alice, apart(face(), 0.56))).status).toBe(403)
    expect(await files()).toBe(0)
    expect(await rows()).toBe(0)
    const response = await shoot('check-in', alice, apart(face(), 0.54))
    expect(response.status).toBe(201)
    expect((await detail(admin, (await response.json<AttendanceRecord>()).id)).check_in_face).toBeCloseTo(0.54, 10)
    expect((await shoot('check-in', alice, face(2))).status).toBe(409) // already in: that comes before the face
  })

  it('refuses another person’s face', async () => {
    const { alice } = await required()
    await enroll(alice, face(1))
    const response = await shoot('check-in', alice, face(2))
    expect(response.status).toBe(403)
    expect((await response.json<{ error: string }>()).error).toMatch(/tidak cocok/)
  })

  it('checks the geofence first, then the face', async () => {
    const { alice } = await required()
    await enroll(alice, face(1))
    const response = await punch('check-in', alice, { latitude: -6.19, longitude: 106.816666, accuracy: 10, photo: jpegDataUrl(), face: face(2) })
    expect(response.status).toBe(403)
    expect((await response.json<{ error: string }>()).error).toMatch(/radius/)
  })

  it('applies to check-out too, and a refused check-out leaves the check-in open', async () => {
    const { admin, alice } = await required()
    await enroll(alice, face())
    const record = await (await shoot('check-in', alice, face())).json<AttendanceRecord>()
    expect((await shoot('check-out', alice, face(2))).status).toBe(403)
    expect((await shoot('check-out', alice)).status).toBe(400)
    expect((await (await call('/api/attendance/today', { cookie: alice })).json<TodayStatus>()).record).toMatchObject({ id: record.id, check_out_at: null })
    const out = await shoot('check-out', alice, apart(face(), 0.2))
    expect(out.status).toBe(200)
    expect((await detail(admin, record.id)).check_out_face).toBeCloseTo(0.2, 10)
  })

  it('ignores the descriptor entirely when the setting is off', async () => {
    const { admin, alice } = await setupTeam()
    const response = await shoot('check-in', alice, 'garbage')
    expect(response.status).toBe(201)
    expect(await detail(admin, (await response.json<AttendanceRecord>()).id)).toMatchObject({ check_in_face: null, check_out_face: null })
  })

  it('does not apply to work reports or leave', async () => {
    const { alice } = await required()
    await enroll(alice, face())
    await shoot('check-in', alice, face())
    expect((await call('/api/attendance/report', { method: 'POST', cookie: alice, body: { kind: 'start', photo: jpegDataUrl() } })).status).toBe(201)
    expect((await call('/api/leave', { method: 'POST', cookie: alice, body: { type: 'sick', start_date: '2027-01-04', end_date: '2027-01-04', reason: 'Demam' } })).status).toBe(201)
  })
})
