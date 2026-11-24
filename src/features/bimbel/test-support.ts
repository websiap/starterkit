import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
import { PASSWORD, accountSession, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// Helpers for the plugin's tests only (never imported by the Worker).

export const db = () => database(env)

/** Runs `fn` against the Durable Object's SQLite, for arranging or checking rows the API does not expose. */
export const withSql = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(db(), (_, state) => fn(state.storage.sql))

export async function userIdOf(username: string) {
  return withSql(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', username).one().id)
}

/** Inserts a branch row directly. Returns its id. */
export const insertBranch = (code = 'PST', name = 'Cabang Pusat') => withSql(sql => sql.exec<{ id: number }>(
  'INSERT INTO bimbel_branches (code, name, qr_secret) VALUES (?, ?, ?) RETURNING id', code, name, 'a'.repeat(64)).one().id)

export type World = {
  admin: string
  /** Signs a new member account in and returns its session cookie and user id. */
  member: (name: string) => Promise<{ cookie: string; id: number }>
}

/** The first admin (central admin) and a factory for member accounts. */
export async function world(): Promise<World> {
  const { cookie: admin } = await bootstrapAdmin()
  return {
    admin,
    member: async (name) => ({ cookie: await accountSession(admin, name, 'member'), id: await userIdOf(name) }),
  }
}

export { PASSWORD }

export const json = <T = unknown>(response: Response) => response.json<T>()

/** A central admin plus helpers that go through the HTTP API, like the browser does. */
export async function api() {
  const w = await world()
  const send = (cookie: string, method: string, path: string, body?: unknown) => call(path, { method, cookie, body })
  return {
    ...w,
    get: (path: string, cookie = w.admin) => send(cookie, 'GET', path),
    post: (path: string, body: unknown, cookie = w.admin) => send(cookie, 'POST', path, body),
    put: (path: string, body: unknown, cookie = w.admin) => send(cookie, 'PUT', path, body),
    patch: (path: string, body: unknown, cookie = w.admin) => send(cookie, 'PATCH', path, body),
    del: (path: string, cookie = w.admin) => send(cookie, 'DELETE', path),
  }
}
export type Api = Awaited<ReturnType<typeof api>>

/** Creates a branch through the API and returns its id. */
export async function newBranch(a: Api, code: string, name = `Cabang ${code}`) {
  const response = await a.post('/api/bimbel/branches', { code, name, address: '' })
  if (response.status !== 201) throw new Error(`branch failed: ${response.status} ${await response.text()}`)
  return (await response.json<{ id: number }>()).id
}

/** Creates a branch admin through the API, signs them in (after the forced password change) and returns their cookie. */
export async function newStaff(a: Api, username: string, branchId: number) {
  const created = await a.post('/api/bimbel/staff', { username, password: PASSWORD, branchId })
  if (created.status !== 201) throw new Error(`staff failed: ${created.status} ${await created.text()}`)
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-staff-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-staff-123!' } }))
}
