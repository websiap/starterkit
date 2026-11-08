import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AttendanceRecord, AttendanceRow, Position } from '@/features/attendance/contract'
import type { Employee } from '@/features/employees/contract'
import { SELFIE } from '@/features/files/contract'
import { parseJpegDataUrl } from '@/features/files/server'
import type { ListPage } from '@/features/list/contract'
import type { Location } from '@/features/locations/contract'
import type { Shift } from '@/features/shifts/contract'
import { JPEG_BYTES, PASSWORD, bootstrapAdmin, call, cookieOf, jpegDataUrl } from './helpers'

const near: Position = { latitude: -6.2 + 0.00045, longitude: 106.816666, accuracy: 10 }
const far: Position = { latitude: -6.19, longitude: 106.816666, accuracy: 10 }
const stored = async () => (await env.FILES.list({ prefix: 'attendance/' })).objects.length

async function post<T>(path: string, cookie: string, body: unknown) {
  const response = await call(path, { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  return response.json<T>()
}

async function login(username: string) {
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}

/** An admin and two employees (alice, bob) who share one shift and one location. */
async function setup() {
  const { cookie: admin } = await bootstrapAdmin()
  const shift = await post<Shift>('/api/admin/shifts', admin, { name: 'Pagi', start_time: '00:00', end_time: '23:59' })
  const location = await post<Location>('/api/admin/locations', admin, { name: 'Kantor', latitude: -6.2, longitude: 106.816666, radius_m: 100 })
  for (const username of ['alice', 'bob']) {
    await post<Employee>('/api/admin/employees', admin, { username, password: PASSWORD, name: username, position: '', phone: '', address: '', joined_on: null, shift_id: shift.id, base_salary: null, location_ids: [location.id] })
  }
  return { admin, alice: await login('alice'), bob: await login('bob') }
}

const punch = (kind: 'check-in' | 'check-out', cookie: string, body: Record<string, unknown>) => call(`/api/attendance/${kind}`, { method: 'POST', cookie, body })

describe('JPEG data URL parsing', () => {
  it('accepts a JPEG and returns its bytes', () => {
    expect(parseJpegDataUrl(jpegDataUrl(), SELFIE.maxBytes)).toEqual(JPEG_BYTES)
  })

  it('rejects other types, wrong signatures, bad base64, and oversize input', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(parseJpegDataUrl(`data:image/png;base64,${btoa('x')}`, 1000)).toBeNull()
    expect(parseJpegDataUrl(`data:image/jpeg;base64,${btoa(String.fromCharCode(...png))}`, 1000)).toBeNull() // PNG bytes claiming to be JPEG
    expect(parseJpegDataUrl('data:image/jpeg;base64,!!!not base64!!!', 1000)).toBeNull()
    expect(parseJpegDataUrl('data:image/jpeg;base64,', 1000)).toBeNull()
    expect(parseJpegDataUrl(`data:image/jpeg;base64,${btoa('<html>script</html>')}`, 1000)).toBeNull()
    expect(parseJpegDataUrl(null, 1000)).toBeNull()
    expect(parseJpegDataUrl(JPEG_BYTES, 1000)).toBeNull()
    const big = new Uint8Array(2000); big.set([0xff, 0xd8, 0xff])
    expect(parseJpegDataUrl(jpegDataUrl(big), 1000)).toBeNull()
    expect(parseJpegDataUrl(jpegDataUrl(big), 2000)).not.toBeNull()
  })
})

describe('selfie on check-in and check-out', () => {
  it('stores the photos and records that they exist', async () => {
    const { alice } = await setup()
    const checkedIn = await punch('check-in', alice, { ...near, photo: jpegDataUrl() })
    expect(checkedIn.status).toBe(201)
    expect(await checkedIn.json<AttendanceRecord>()).toMatchObject({ check_in_photo: true, check_out_photo: false })
    const checkedOut = await punch('check-out', alice, { ...near, photo: jpegDataUrl() })
    expect(checkedOut.status).toBe(200)
    expect(await checkedOut.json<AttendanceRecord>()).toMatchObject({ check_in_photo: true, check_out_photo: true })
    expect(await stored()).toBe(2)
    const history = await (await call('/api/attendance', { cookie: alice })).json<ListPage<AttendanceRow>>()
    expect(history.items[0]).toMatchObject({ check_in_photo: true, check_out_photo: true })
  })

  it('requires a valid JPEG selfie', async () => {
    const { alice } = await setup()
    for (const photo of [undefined, null, '', 'photo', `data:image/png;base64,${btoa('x')}`, `data:image/jpeg;base64,${btoa('<html>')}`]) {
      expect((await punch('check-in', alice, { ...near, photo })).status).toBe(400)
    }
    expect(await stored()).toBe(0)
    expect((await call('/api/attendance/today', { cookie: alice })).status).toBe(200)
  })

  it('keeps no stored file when the punch is refused', async () => {
    const { alice } = await setup()
    expect((await punch('check-in', alice, { ...far, photo: jpegDataUrl() })).status).toBe(403) // outside the radius
    expect((await punch('check-out', alice, { ...near, photo: jpegDataUrl() })).status).toBe(409) // no check-in yet
    expect(await stored()).toBe(0)
    expect((await punch('check-in', alice, { ...near, photo: jpegDataUrl() })).status).toBe(201)
    expect((await punch('check-in', alice, { ...near, photo: jpegDataUrl() })).status).toBe(409) // second check-in
    expect(await stored()).toBe(1)
  })

  it('refuses a body over the core limit before anything is stored', async () => {
    const { alice } = await setup()
    const response = await punch('check-in', alice, { ...near, photo: 'data:image/jpeg;base64,' + 'A'.repeat(600_000) })
    expect(response.status).toBe(413)
    expect(await stored()).toBe(0)
  })
})

describe('serving a selfie', () => {
  async function checkedIn() {
    const ctx = await setup()
    const record = await (await punch('check-in', ctx.alice, { ...near, photo: jpegDataUrl() })).json<AttendanceRecord>()
    return { ...ctx, id: record.id }
  }

  it('lets the owner and an admin read it, and nobody else', async () => {
    const { admin, alice, bob, id } = await checkedIn()
    const own = await call(`/api/attendance/${id}/in`, { cookie: alice })
    expect(own.status).toBe(200)
    expect(own.headers.get('content-type')).toBe('image/jpeg')
    expect(own.headers.get('x-content-type-options')).toBe('nosniff')
    expect(new Uint8Array(await own.arrayBuffer())).toEqual(JPEG_BYTES)
    expect((await call(`/api/attendance/${id}/in`, { cookie: admin })).status).toBe(200)
    expect((await call(`/api/attendance/${id}/in`, { cookie: bob })).status).toBe(404) // not found rather than forbidden: no leak
    expect((await call(`/api/attendance/${id}/in`)).status).toBe(401)
  })

  it('returns 404 for a missing photo, row, or an unknown kind', async () => {
    const { alice, id } = await checkedIn()
    expect((await call(`/api/attendance/${id}/out`, { cookie: alice })).status).toBe(404) // no check-out yet
    expect((await call('/api/attendance/999/in', { cookie: alice })).status).toBe(404)
    expect((await call(`/api/attendance/${id}/side`, { cookie: alice })).status).toBe(400)
    expect((await call('/api/attendance/abc/in', { cookie: alice })).status).toBe(400)
  })

  it('keeps the object keys out of every response', async () => {
    const { alice } = await checkedIn()
    const text = await (await call('/api/attendance', { cookie: alice })).text()
    const today = await (await call('/api/attendance/today', { cookie: alice })).text()
    expect(text + today).not.toMatch(/attendance\/[0-9a-f-]{36}\.jpg/)
  })
})
