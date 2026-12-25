import { expect } from 'vitest'
import type { Position, Settings } from '@/features/attendance/contract'
import type { Employee } from '@/features/employees/contract'
import type { Location } from '@/features/locations/contract'
import type { Shift } from '@/features/shifts/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from './test-helpers'

/** About 50 m from the test location (inside its 100 m radius) and about 1.1 km away. */
export const near: Position = { latitude: -6.2 + 0.00045, longitude: 106.816666, accuracy: 10 }
export const far: Position = { latitude: -6.19, longitude: 106.816666, accuracy: 10 }

export async function post<T>(path: string, cookie: string, body: unknown) {
  const response = await call(path, { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  return response.json<T>()
}

/** Logs in an account that has a temporary password, replaces it, and returns the session cookie. */
export async function login(username: string) {
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}

/**
 * An admin and two employees (alice, bob) who share one all-day shift (00:00–23:59, so a check-in works at any time of
 * day) and one 100 m location.
 */
export async function setupTeam() {
  const { cookie: admin } = await bootstrapAdmin()
  const shift = await post<Shift>('/api/admin/shifts', admin, { name: 'Pagi', start_time: '00:00', end_time: '23:59' })
  const location = await post<Location>('/api/admin/locations', admin, { name: 'Kantor', latitude: -6.2, longitude: 106.816666, radius_m: 100 })
  const users: Record<string, number> = {}
  for (const username of ['alice', 'bob']) {
    const employee = await post<Employee>('/api/admin/employees', admin, { username, password: PASSWORD, name: username, position: '', phone: '', address: '', joined_on: null, shift_id: shift.id, base_salary: null, location_ids: [location.id] })
    users[username] = employee.user_id
  }
  return { admin, alice: await login('alice'), bob: await login('bob'), aliceId: users.alice!, bobId: users.bob!, shiftId: shift.id, locationId: location.id }
}

/** Adds another employee (temporary password, never logs in) on the team's shift and location. Returns the user id. */
export async function addEmployee(admin: string, team: { shiftId: number; locationId: number }, username: string, name = username) {
  const employee = await post<Employee>('/api/admin/employees', admin, { username, password: PASSWORD, name, position: '', phone: '', address: '', joined_on: null, shift_id: team.shiftId, base_salary: null, location_ids: [team.locationId] })
  return employee.user_id
}

export const punch = (kind: 'check-in' | 'check-out', cookie: string, body: Record<string, unknown>) => call(`/api/attendance/${kind}`, { method: 'POST', cookie, body })

const SETTING_KEYS = {
  late_tolerance_min: 'attendance.lateToleranceMin',
  timezone: 'attendance.timezone',
  allow_photo_upload: 'attendance.allowPhotoUpload',
  require_face: 'attendance.requireFace',
  allow_outside: 'attendance.allowOutside',
  period_end_day: 'attendance.periodEndDay',
} as const

/** Saves attendance settings the way an admin does in /admin/settings: one section, only the fields that change. */
export const saveSettings = (cookie: string, values: { [K in keyof Settings]?: unknown }) =>
  call('/api/admin/settings/attendance', {
    method: 'PUT', cookie,
    body: { changes: Object.fromEntries(Object.entries(values).map(([key, value]) => [SETTING_KEYS[key as keyof Settings], value])) },
  })
