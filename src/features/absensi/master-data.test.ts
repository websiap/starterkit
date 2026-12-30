import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { Employee } from '@/features/employees/contract'
import type { Location } from '@/features/locations/contract'
import { settingsFromListing } from '@/features/attendance/contract'
import type { SettingsMap } from '@/features/settings/contract'
import { SHIFT_SET_PARTS, shiftSet, type Shift } from '@/features/shifts/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf, roleChange } from './test-helpers'
import { saveSettings } from './team'

const shiftBody = { name: 'Pagi', start_time: '08:00', end_time: '16:00' }
const locationBody = { name: 'Kantor pusat', latitude: -6.2, longitude: 106.816666, radius_m: 100 }
const profile = { name: 'Alice Wijaya', position: 'Kasir', phone: '0812-345', address: 'Jakarta', joined_on: '2026-01-15', shift_id: null, base_salary: 4_500_000, location_ids: [] as number[] }

async function create<T>(path: string, cookie: string, body: unknown, status = 201) {
  const response = await call(path, { method: 'POST', cookie, body })
  expect(response.status).toBe(status)
  return response.json<T>()
}
const list = async <T>(path: string, cookie: string) => (await call(path, { cookie })).json<ListPage<T>>()
const newEmployee = (cookie: string, username: string, extra: Record<string, unknown> = {}) =>
  call('/api/admin/employees', { method: 'POST', cookie, body: { username, password: PASSWORD, ...profile, ...extra } })

describe('shifts', () => {
  it('creates, lists, updates, and deletes', async () => {
    const { cookie } = await bootstrapAdmin()
    const shift = await create<Shift>('/api/admin/shifts', cookie, shiftBody)
    expect(shift).toMatchObject({ ...shiftBody, employee_count: 0 })
    await create('/api/admin/shifts', cookie, { name: 'Malam', start_time: '22:00', end_time: '06:00' })
    expect((await list<Shift>('/api/admin/shifts', cookie)).items.map(s => s.name)).toEqual(['Pagi', 'Malam'])
    expect((await list<Shift>('/api/admin/shifts?q=mal', cookie)).items.map(s => s.name)).toEqual(['Malam'])
    const updated = await call(`/api/admin/shifts/${shift.id}`, { method: 'PUT', cookie, body: { ...shiftBody, name: 'Pagi 2' } })
    expect((await updated.json<Shift>()).name).toBe('Pagi 2')
    expect((await call(`/api/admin/shifts/${shift.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/shifts/${shift.id}`, { method: 'DELETE', cookie })).status).toBe(404)
    expect((await call('/api/admin/shifts/999', { method: 'PUT', cookie, body: shiftBody })).status).toBe(404)
  })

  it('validates input and ids', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const body of [
      { ...shiftBody, name: '  ' }, { ...shiftBody, name: 'x'.repeat(101) },
      { ...shiftBody, start_time: '24:00' }, { ...shiftBody, end_time: '8:00' }, { ...shiftBody, end_time: '08:00' },
      { name: 'Tanpa jam' },
    ]) expect((await call('/api/admin/shifts', { method: 'POST', cookie, body })).status).toBe(400)
    expect((await call('/api/admin/shifts/abc', { method: 'PUT', cookie, body: shiftBody })).status).toBe(400)
  })

  it('creates a set that covers 24 hours, all or nothing', async () => {
    const { cookie } = await bootstrapAdmin()
    const post = (body: unknown) => call('/api/admin/shifts/set', { method: 'POST', cookie, body })
    const response = await post({ start_time: '08:00', names: ['Pagi', 'Sore', 'Malam'] })
    expect(response.status).toBe(201)
    const times = (shifts: Shift[]) => shifts.map((s) => `${s.name} ${s.start_time}-${s.end_time}`)
    expect(times((await response.json<{ items: Shift[] }>()).items)).toEqual(['Pagi 08:00-16:00', 'Sore 16:00-00:00', 'Malam 00:00-08:00'])
    for (const body of [
      { start_time: '24:00', names: ['A', 'B'] }, { start_time: '08:00', names: ['A'] }, { start_time: '08:00', names: Array(13).fill('A') },
      { start_time: '08:00', names: ['A', ' '] }, { start_time: '08:00', names: ['A', 'x'.repeat(101)] }, { start_time: '08:00', names: 'AB' }, { start_time: '08:00' },
    ]) expect((await post(body)).status, JSON.stringify(body)).toBe(400)
    expect((await list<Shift>('/api/admin/shifts', cookie)).total).toBe(3)
    expect((await call('/api/admin/shifts/set', { method: 'POST', body: { start_time: '08:00', names: ['A', 'B'] } })).status).toBe(401)
  })

  it('divides the day into equal shifts that follow each other', () => {
    for (let parts: number = SHIFT_SET_PARTS.min; parts <= SHIFT_SET_PARTS.max; parts++) {
      const set = shiftSet('07:30', parts)
      expect(set).toHaveLength(parts)
      set.forEach((shift, index) => expect(shift.end_time).toBe(set[(index + 1) % parts]!.start_time))
    }
    // 24 hours do not divide by 7 into whole minutes: 3 h 25 or 26 min each.
    expect(shiftSet('00:00', 7).map((s) => s.start_time)).toEqual(['00:00', '03:26', '06:51', '10:17', '13:43', '17:09', '20:34'])
    const names = (start: string, parts: number) => shiftSet(start, parts).map((s) => s.name).join(' ')
    expect(names('07:00', 3)).toBe('Pagi Siang Malam')
    expect(names('22:00', 3)).toBe('Malam Pagi Siang')
    expect(names('00:00', 3)).toBe('Malam Pagi Siang')
    expect(names('19:00', 2)).toBe('Malam Pagi')
    expect(names('06:00', 4)).toBe('Shift 1 Shift 2 Shift 3 Shift 4')
  })

  it('refuses to delete a shift that employees use', async () => {
    const { cookie } = await bootstrapAdmin()
    const shift = await create<Shift>('/api/admin/shifts', cookie, shiftBody)
    await newEmployee(cookie, 'alice', { shift_id: shift.id })
    const response = await call(`/api/admin/shifts/${shift.id}`, { method: 'DELETE', cookie })
    expect(response.status).toBe(409)
    expect((await list<Shift>('/api/admin/shifts', cookie)).items[0]!.employee_count).toBe(1)
  })
})

describe('locations', () => {
  it('creates, updates, and deletes', async () => {
    const { cookie } = await bootstrapAdmin()
    const location = await create<Location>('/api/admin/locations', cookie, locationBody)
    expect(location).toMatchObject({ name: 'Kantor pusat', radius_m: 100, employee_count: 0 })
    const updated = await call(`/api/admin/locations/${location.id}`, { method: 'PUT', cookie, body: { ...locationBody, radius_m: 250 } })
    expect((await updated.json<Location>()).radius_m).toBe(250)
    expect((await call(`/api/admin/locations/${location.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await list<Location>('/api/admin/locations', cookie)).total).toBe(0)
  })

  it('validates coordinates and radius', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const body of [
      { ...locationBody, latitude: 91 }, { ...locationBody, longitude: -181 }, { ...locationBody, latitude: '1' },
      { ...locationBody, radius_m: 9 }, { ...locationBody, radius_m: 5001 }, { ...locationBody, radius_m: 10.5 }, { ...locationBody, name: '' },
    ]) expect((await call('/api/admin/locations', { method: 'POST', cookie, body })).status).toBe(400)
    expect((await call('/api/admin/locations', { method: 'POST', cookie, body: { ...locationBody, radius_m: 10, latitude: -90, longitude: 180 } })).status).toBe(201)
  })

  it('deleting a location releases its employees', async () => {
    const { cookie } = await bootstrapAdmin()
    const location = await create<Location>('/api/admin/locations', cookie, locationBody)
    await newEmployee(cookie, 'alice', { location_ids: [location.id] })
    expect((await list<Location>('/api/admin/locations', cookie)).items[0]!.employee_count).toBe(1)
    await call(`/api/admin/locations/${location.id}`, { method: 'DELETE', cookie })
    expect((await list<Employee>('/api/admin/employees', cookie)).items[0]!.location_ids).toEqual([])
  })
})

describe('employees', () => {
  it('creates a member account and profile with shift and locations', async () => {
    const { cookie } = await bootstrapAdmin()
    const shift = await create<Shift>('/api/admin/shifts', cookie, shiftBody)
    const a = await create<Location>('/api/admin/locations', cookie, locationBody)
    const b = await create<Location>('/api/admin/locations', cookie, { ...locationBody, name: 'Cabang' })
    const response = await newEmployee(cookie, ' Alice ', { shift_id: shift.id, location_ids: [a.id, b.id] })
    expect(response.status).toBe(201)
    const employee = await response.json<Employee>()
    expect(employee).toMatchObject({ username: 'alice', name: 'Alice Wijaya', shift_name: 'Pagi', base_salary: 4_500_000, active: true, must_change_password: true })
    expect(employee.location_ids.sort()).toEqual([a.id, b.id].sort())

    // The account can log in with the temporary password and is a plain member.
    const login = await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: PASSWORD } })
    expect(login.status).toBe(200)
    expect((await login.json<{ user: { role: string } }>()).user.role).toBe('member')
    expect((await call('/api/admin/employees', { cookie: cookieOf(login) })).status).toBe(403)
  })

  it('leaves no account behind when the profile is invalid or a reference is missing', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await newEmployee(cookie, 'bob', { name: '' })).status).toBe(400)
    expect((await newEmployee(cookie, 'bob', { shift_id: 999 })).status).toBe(422)
    expect((await newEmployee(cookie, 'bob', { location_ids: [999] })).status).toBe(422)
    expect((await call('/api/admin/users', { cookie })).status).toBe(200)
    const users = await list<{ username: string }>('/api/admin/users', cookie)
    expect(users.items.map(u => u.username)).toEqual(['owner'])
    // The username is free again afterwards.
    expect((await newEmployee(cookie, 'bob')).status).toBe(201)
  })

  it('rejects duplicate usernames and bad profile fields', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await newEmployee(cookie, 'alice')).status).toBe(201)
    expect((await newEmployee(cookie, 'alice')).status).toBe(409)
    for (const extra of [
      { phone: 'abc' }, { phone: '1'.repeat(21) }, { joined_on: '2026-02-30' }, { joined_on: '2026-13-45' }, { joined_on: '0000-00-00' }, { joined_on: 'kemarin' },
      { base_salary: -1 }, { base_salary: 1.5 }, { location_ids: [1, 1] }, { location_ids: ['1'] }, { shift_id: 0 },
    ]) expect((await newEmployee(cookie, 'carol', extra)).status).toBe(400)
    expect((await call('/api/admin/employees', { method: 'POST', cookie, body: { ...profile } })).status).toBe(400)
  })

  it('lists with search, sort, and status filter, then updates the profile', async () => {
    const { cookie } = await bootstrapAdmin()
    const shift = await create<Shift>('/api/admin/shifts', cookie, shiftBody)
    const location = await create<Location>('/api/admin/locations', cookie, locationBody)
    const alice = await (await newEmployee(cookie, 'alice', { name: 'Alice', shift_id: shift.id })).json<Employee>()
    const bob = await (await newEmployee(cookie, 'bobby', { name: 'Bob' })).json<Employee>()
    const names = async (query: string) => (await list<Employee>(`/api/admin/employees${query}`, cookie)).items.map(e => e.name)
    expect(await names('')).toEqual(['Alice', 'Bob'])
    expect(await names('?sort=-name')).toEqual(['Bob', 'Alice'])
    expect(await names('?sort=shift')).toEqual(['Bob', 'Alice'])
    expect(await names('?q=bobby')).toEqual(['Bob'])
    expect((await list<Employee>('/api/admin/employees?size=1&page=2', cookie)).items.map(e => e.name)).toEqual(['Bob'])

    await call(`/api/admin/users/${bob.user_id}`, { method: 'PUT', cookie, body: { active: false } })
    expect(await names('?status=inactive')).toEqual(['Bob'])
    expect(await names('?status=active')).toEqual(['Alice'])

    const updated = await call(`/api/admin/employees/${alice.id}`, { method: 'PUT', cookie, body: { ...profile, name: 'Alice B', shift_id: null, location_ids: [location.id] } })
    expect(updated.status).toBe(200)
    expect(await updated.json<Employee>()).toMatchObject({ name: 'Alice B', shift_id: null, shift_name: null, location_ids: [location.id], username: 'alice' })
    expect((await call('/api/admin/employees/999', { method: 'PUT', cookie, body: profile })).status).toBe(404)
    expect((await call(`/api/admin/employees/${alice.id}`, { method: 'PUT', cookie, body: { ...profile, shift_id: 999 } })).status).toBe(422)
  })

  it('lists the role, which tells the reset dialog when the server asks for the acting admin\'s own password', async () => {
    const { cookie } = await bootstrapAdmin()
    const alice = await (await newEmployee(cookie, 'alice')).json<Employee>()
    const update = (body: object) => call(`/api/admin/users/${alice.user_id}`, { method: 'PUT', cookie, body })
    const role = async () => (await list<Employee>('/api/admin/employees', cookie)).items[0]!.role
    const password = 'Temporary-reset-123!'

    expect(await role()).toBe('member')
    expect((await update({ password })).status).toBe(200)

    expect((await update(roleChange('admin'))).status).toBe(200)
    expect(await role()).toBe('admin')
    expect((await update({ password })).status).toBe(400)
    expect((await update({ password, current_password: 'Wrong-password-123!' })).status).toBe(400)
    expect((await update({ password, current_password: PASSWORD })).status).toBe(200)
  })
})

describe('settings', () => {
  const read = async (cookie: string) => settingsFromListing((await (await call('/api/admin/settings', { cookie })).json<{ settings: SettingsMap }>()).settings)

  it('returns defaults and saves changes', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await read(cookie)).toEqual({ late_tolerance_min: 15, timezone: 'Asia/Jakarta', allow_photo_upload: false, require_face: false, allow_outside: true, period_end_day: 0 })
    const saved = await saveSettings(cookie, { late_tolerance_min: 0, timezone: 'Asia/Makassar', allow_photo_upload: true })
    expect(saved.status).toBe(200)
    expect(await read(cookie)).toEqual({ late_tolerance_min: 0, timezone: 'Asia/Makassar', allow_photo_upload: true, require_face: false, allow_outside: true, period_end_day: 0 })
  })

  it('rejects invalid values and saves nothing', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const values of [
      { late_tolerance_min: -1 }, { late_tolerance_min: 241 }, { late_tolerance_min: 1.5 }, { late_tolerance_min: '5' },
      { timezone: 'Mars/Olympus' }, { allow_photo_upload: 'yes' }, { allow_photo_upload: 1 },
      { period_end_day: '0' }, { period_end_day: '29' }, { period_end_day: 24 },
    ]) expect((await saveSettings(cookie, { ...values, require_face: true })).status, JSON.stringify(values)).toBe(422)
    expect(await read(cookie)).toEqual({ late_tolerance_min: 15, timezone: 'Asia/Jakarta', allow_photo_upload: false, require_face: false, allow_outside: true, period_end_day: 0 })
  })
})

describe('access', () => {
  it('keeps every master-data endpoint admin-only', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'member', password: PASSWORD, role: 'member' } })
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'member', password: PASSWORD } }))
    await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
    const member = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'member', password: 'Permanent-member-123!' } }))
    for (const path of ['/api/admin/shifts', '/api/admin/locations', '/api/admin/employees', '/api/admin/settings']) {
      expect((await call(path, { cookie: member })).status).toBe(403)
      expect((await call(path)).status).toBe(401)
    }
    expect((await call('/api/admin/shifts', { method: 'POST', cookie: member, body: shiftBody })).status).toBe(403)
  })
})
