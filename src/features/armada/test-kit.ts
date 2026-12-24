import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { vi } from 'vitest'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { BookingDetail, Car } from './contract'

// Helpers for the plugin's tests only (never imported by the Worker).

export const db = () => database(env)

/** Runs `fn` against the Durable Object's SQLite, to arrange or check rows the API does not expose. */
export const withSql = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(db(), (_, state) => fn(state.storage.sql))

/**
 * Holds the clock at a moment, given with its offset (`2027-03-10T00:30+07:00`), until `vi.useRealTimers()`. Sessions
 * stay signed in.
 */
export async function travel(at: string) {
  const now = Date.parse(at)
  if (!Number.isFinite(now)) throw new Error(`Not a moment: ${at}`)
  vi.useFakeTimers({ toFake: ['Date'], now })
  await withSql((sql) => sql.exec('UPDATE auth_sessions SET expires_at = ?', now + 7 * 86_400_000).toArray())
}

/** An admin, a factory for employees, and short calls that go through the HTTP API like the browser. */
export async function office() {
  const { cookie: admin, user } = await bootstrapAdmin()
  const send = (method: string, path: string, cookie: string, body?: unknown) => call(path, { method, cookie, body })
  return {
    admin, adminId: user.id,
    /** Signs a new employee in; the display name is set too (or left empty). */
    employee: async (name: string, displayName = name) => {
      const cookie = await accountSession(admin, name)
      const id = await withSql((sql) => sql.exec<{ id: number }>('UPDATE users SET display_name = ? WHERE username = ? RETURNING id', displayName, name).one().id)
      return { cookie, id }
    },
    get: (path: string, cookie = admin) => send('GET', path, cookie),
    post: (path: string, body: unknown = {}, cookie = admin) => send('POST', path, cookie, body),
    put: (path: string, body: unknown, cookie = admin) => send('PUT', path, cookie, body),
    del: (path: string, cookie = admin) => send('DELETE', path, cookie),
  }
}
export type Office = Awaited<ReturnType<typeof office>>

export const carBody = (over: Record<string, unknown> = {}) => ({ name: 'Avanza', plate: 'B 1234 XY', seats: 7, fuel: 'bensin', features: ['AC'], notes: '', available: true, ...over })

/** Adds a car through the API. */
export async function newCar(o: Office, over: Record<string, unknown> = {}): Promise<Car> {
  const response = await o.post('/api/admin/armada/cars', carBody(over))
  if (response.status !== 201) throw new Error(`car failed: ${response.status} ${await response.text()}`)
  return response.json<Car>()
}

export const errorOf = async (response: Response) => ({ status: response.status, error: (await response.json<{ error?: string }>()).error })

/** Times are the office's wall clock. */
export const bookingBody = (car: { id: number }, start: string, end: string, over: Record<string, unknown> = {}) =>
  ({ car_id: car.id, start, end, purpose: 'dinas', destination: 'Bandung', distance_km: 120, ...over })

/** Books through the API, as the admin unless a cookie is given. */
export async function newBooking(o: Office, car: { id: number }, start: string, end: string, over: Record<string, unknown> = {}, cookie = o.admin): Promise<BookingDetail> {
  const response = await o.post('/api/armada/bookings', bookingBody(car, start, end, over), cookie)
  if (response.status !== 201) throw new Error(`booking failed: ${response.status} ${await response.text()}`)
  return response.json<BookingDetail>()
}
