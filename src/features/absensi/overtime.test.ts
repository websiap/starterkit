import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Position } from '@/features/attendance/contract'
import { isFailure, type Failure } from '@/features/common/contract'
import type { Employee } from '@/features/employees/contract'
import type { ListPage } from '@/features/list/contract'
import type { Location } from '@/features/locations/contract'
import type { AdminOvertime, OvertimeRecord } from '@/features/overtime/contract'
import { finishOvertime, getTodayOvertime, listAllOvertime, overtimePhotoKey, startOvertime } from '@/features/overtime/server'
import type { Shift } from '@/features/shifts/contract'
import type { Requested } from '@/features/review/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf, jpegDataUrl } from './test-helpers'

const CENTER = { latitude: -6.2, longitude: 106.816666 }
const near: Position = { ...CENTER, accuracy: 10 }
const far: Position = { ...CENTER, latitude: CENTER.latitude + 0.01, accuracy: 10 }
const at = (time: string, day = '2026-11-09') => new Date(`${day}T${time}:00Z`)
const input = { instruction: 'Mas Hafid: selesaikan cetakan', detail: '' }

async function post<T>(path: string, cookie: string, body: unknown) {
  const response = await call(path, { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  return response.json<T>()
}

async function setup(withLocation = true) {
  const { cookie: admin } = await bootstrapAdmin()
  const shift = await post<Shift>('/api/admin/shifts', admin, { name: 'Pagi', start_time: '08:00', end_time: '16:00' })
  const location = await post<Location>('/api/admin/locations', admin, { name: 'Kantor', ...CENTER, radius_m: 100 })
  const create = (username: string) => post<Employee>('/api/admin/employees', admin, {
    username, password: PASSWORD, name: username, position: '', phone: '', address: '', joined_on: null, shift_id: shift.id, base_salary: null, location_ids: withLocation ? [location.id] : [],
  })
  const alice = await create('alice')
  const bob = await create('bob')
  const login = async (username: string) => {
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
    await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-user-123!' } })
    return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-user-123!' } }))
  }
  return { admin, alice: alice.user_id, bob: bob.user_id, aliceCookie: await login('alice'), bobCookie: await login('bob') }
}

const run = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
const ok = (result: OvertimeRecord | Requested | Failure) => { expect(result).not.toHaveProperty('requested'); expect(isFailure(result)).toBe(false); return result as OvertimeRecord }
const failure = (result: OvertimeRecord | Requested | Failure, status: number, message?: RegExp) => {
  expect(result).toMatchObject({ status })
  if (message) expect((result as Failure).error).toMatch(message)
}

describe('incidental overtime', () => {
  it('starts and finishes one session per local day', async () => {
    const { alice } = await setup()
    const started = ok(await run((sql) => startOvertime(sql, alice, near, 'start.jpg', input, at('11:00'))))
    expect(started).toMatchObject({ date: '2026-11-09', instruction: input.instruction, end_at: null, start_photo: true, end_photo: false })
    failure(await run((sql) => startOvertime(sql, alice, near, 'again.jpg', input, at('11:30'))), 409, /sedang berjalan/)
    expect((await run((sql) => getTodayOvertime(sql, alice, at('11:30')))).record?.id).toBe(started.id)
    const finished = ok(await run((sql) => finishOvertime(sql, alice, near, 'end.jpg', at('13:00'))))
    expect(finished).toMatchObject({ id: started.id, end_photo: true })
    expect(finished.end_at).toBe('2026-11-09T13:00:00.000Z')
    failure(await run((sql) => finishOvertime(sql, alice, near, 'end2.jpg', at('13:30'))), 409, /belum memulai|sudah menyelesaikan/)
    failure(await run((sql) => startOvertime(sql, alice, near, 'again.jpg', input, at('14:00'))), 409, /sudah menyelesaikan/)
    ok(await run((sql) => startOvertime(sql, alice, near, 's.jpg', input, at('11:00', '2026-11-10'))))
  })

  it('needs a session to finish, a work location, and a position inside the radius', async () => {
    const { alice } = await setup()
    failure(await run((sql) => finishOvertime(sql, alice, near, 'e.jpg', at('13:00'))), 409, /belum memulai/)
    failure(await run((sql) => startOvertime(sql, alice, far, 's.jpg', input, at('11:00'))), 403, /di luar radius/)
    expect((await run((sql) => getTodayOvertime(sql, alice, at('11:00')))).record).toBeNull()
  })

  it('refuses an account without a location, and a non-employee', async () => {
    const { alice } = await setup(false)
    failure(await run((sql) => startOvertime(sql, alice, near, 's.jpg', input, at('11:00'))), 403, /lokasi kerja/)
    failure(await run((sql) => startOvertime(sql, 99999, near, 's.jpg', input, at('11:00'))), 403, /karyawan/)
  })

  it('continues a session that runs past midnight', async () => {
    const { alice } = await setup()
    ok(await run((sql) => startOvertime(sql, alice, near, 's.jpg', input, at('15:00')))) // 22:00 local
    const finished = ok(await run((sql) => finishOvertime(sql, alice, near, 'e.jpg', at('19:00', '2026-11-09')))) // 02:00 local next day
    expect(finished.date).toBe('2026-11-09')
  })

  it('validates the start request and keeps photos private to their owner and admins', async () => {
    const { admin, alice, aliceCookie, bobCookie } = await setup()
    const photo = jpegDataUrl()
    const body = { ...near, photo }
    expect((await call('/api/overtime/start', { method: 'POST', cookie: aliceCookie, body: { ...body, instruction: '  ' } })).status).toBe(400)
    expect((await call('/api/overtime/start', { method: 'POST', cookie: aliceCookie, body: { ...body, instruction: 'x'.repeat(501) } })).status).toBe(400)
    expect((await call('/api/overtime/start', { method: 'POST', cookie: aliceCookie, body: { instruction: 'ok', ...near } })).status).toBe(400)
    expect((await call('/api/overtime/start', { method: 'POST', cookie: aliceCookie, body: { ...body, latitude: 200, instruction: 'ok' } })).status).toBe(400)
    // Outside the radius: refused, and the stored selfie is deleted again.
    expect((await call('/api/overtime/start', { method: 'POST', cookie: aliceCookie, body: { ...body, latitude: far.latitude, instruction: 'ok' } })).status).toBe(403)
    expect((await env.FILES.list({ prefix: 'overtime/' })).objects).toHaveLength(0)

    const started = await call('/api/overtime/start', { method: 'POST', cookie: aliceCookie, body: { ...body, instruction: 'Lembur cetak' } })
    expect(started.status).toBe(201)
    const record = await started.json<OvertimeRecord>()
    expect((await env.FILES.list({ prefix: 'overtime/' })).objects).toHaveLength(1)
    expect((await call(`/api/overtime/${record.id}/start`, { cookie: aliceCookie })).status).toBe(200)
    expect((await call(`/api/overtime/${record.id}/start`, { cookie: admin })).status).toBe(200)
    expect((await call(`/api/overtime/${record.id}/start`, { cookie: bobCookie })).status).toBe(404)
    expect((await call(`/api/overtime/${record.id}/end`, { cookie: aliceCookie })).status).toBe(404)
    expect((await call(`/api/overtime/${record.id}/other`, { cookie: aliceCookie })).status).toBe(400)
    expect(await run((sql) => overtimePhotoKey(sql, { id: alice, admin: false }, record.id, 'start'))).toMatch(/^overtime\/.+\.jpg$/)
  })

  it('lists for the owner only, and for admins with filters', async () => {
    const { admin, alice, bob, aliceCookie, bobCookie } = await setup()
    ok(await run((sql) => startOvertime(sql, alice, near, 's.jpg', { instruction: 'Cetak brosur', detail: 'Iya' }, at('11:00', '2026-11-09'))))
    ok(await run((sql) => startOvertime(sql, bob, near, 's.jpg', { instruction: 'Jilid buku', detail: '' }, at('11:00', '2026-11-12'))))
    expect((await (await call('/api/overtime', { cookie: aliceCookie })).json<ListPage<OvertimeRecord>>()).items.map((r) => r.instruction)).toEqual(['Cetak brosur'])
    expect((await (await call('/api/overtime', { cookie: bobCookie })).json<ListPage<OvertimeRecord>>()).items.map((r) => r.instruction)).toEqual(['Jilid buku'])
    expect((await call('/api/admin/overtime', { cookie: aliceCookie })).status).toBe(403)
    const names = async (query: string) => (await (await call(`/api/admin/overtime${query}`, { cookie: admin })).json<ListPage<AdminOvertime>>()).items.map((r) => r.username)
    expect(await names('')).toEqual(['bob', 'alice'])
    expect(await names('?from=2026-11-10')).toEqual(['bob'])
    expect(await names('?to=2026-11-10')).toEqual(['alice'])
    expect(await names(`?employee=${alice}`)).toEqual(['alice'])
    expect(await names('?q=jilid')).toEqual(['bob'])
    expect(await names('?punch=open')).toEqual(['bob', 'alice'])
    expect(await names('?punch=done')).toEqual([])
    expect(await run((sql) => listAllOvertime(sql, '?from=bad&employee=0').total)).toBe(2)
  })
})
