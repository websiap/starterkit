import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
import type { ListPage } from '@/features/list/contract'
import type { AcademicYear, SchoolClass, Student } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// Helpers for the plugin's tests only (never imported by the Worker).

export const db = () => database(env)

/** Runs `fn` against the Durable Object's SQLite, for arranging or checking rows the API does not expose. */
export const withSql = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(db(), (_, state) => fn(state.storage.sql))

export const userIdOf = (username: string) => withSql(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', username).one().id)

/** The first admin (bendahara) and a factory for member accounts, optionally made cashiers by a direct row. */
export async function world() {
  const { cookie: admin } = await bootstrapAdmin()
  const member = async (name: string, cashier = false) => {
    const cookie = await accountSession(admin, name, 'member')
    const id = await userIdOf(name)
    if (cashier) await withSql(sql => sql.exec('INSERT INTO schoolpay_staff (user_id) VALUES (?)', id))
    return { cookie, id }
  }
  const send = (method: string, path: string, body?: unknown, cookie = admin) => call(path, { method, body, cookie })
  return { admin, member, get: (path: string, cookie = admin) => call(path, { cookie }), send }
}

/** A world with the active year 2026/2027 (classes 7A, 7B) and the next year 2027/2028 (class 8A). */
export async function school() {
  const w = await world()
  const json = async <T>(response: Promise<Response>) => (await response).json<T>()
  const year = await json<AcademicYear>(w.send('POST', '/api/schoolpay/years', { startYear: 2026 }))
  const next = await json<AcademicYear>(w.send('POST', '/api/schoolpay/years', { startYear: 2027 }))
  const c7a = await json<SchoolClass>(w.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: '7A', grade: 7 }))
  const c7b = await json<SchoolClass>(w.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: '7B', grade: 7 }))
  const c8a = await json<SchoolClass>(w.send('POST', `/api/schoolpay/classes?tahun=${next.id}`, { name: '8A', grade: 8 }))
  const add = (nis: string, name: string, classId: number | null = c7a.id) => json<Student>(w.send('POST', '/api/schoolpay/students', { nis, name, classId, guardianPhone: '0812 3456 7890' }))
  const list = (query = '', cookie?: string) => json<ListPage<Student> & { yearId: number | null }>(w.send('GET', `/api/schoolpay/students${query}`, undefined, cookie))
  return { ...w, json, year, next, c7a, c7b, c8a, add, list }
}
