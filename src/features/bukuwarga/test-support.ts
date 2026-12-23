import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { dumpChunks } from '@/features/backup/dump'
import { STAFF_ROLES, addMonths, type DuesType, type HouseDetail, type HouseDues, type Role, type StaffRole } from './contract'
import { forgetLedger } from './ledger'
import { todayIn } from '@/ui/period'

// Helpers for the plugin's tests only (never imported by the Worker).

export const db = () => database(env)
/** Runs `fn` against the Durable Object's SQLite, to arrange or check rows the API does not expose. */
export const withSql = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(db(), (_, state) => {
  const result = fn(state.storage.sql)
  forgetLedger(state.storage.sql)
  return result
})
export const TODAY = todayIn('Asia/Jakarta')
export const MONTH = TODAY.slice(0, 7)
export const month = (by: number) => addMonths(MONTH, by)

/** The admin, and `api` to call as the admin (or with another cookie). `api` returns the status with the parsed body. */
export async function world() {
  const { cookie: admin, user } = await bootstrapAdmin()
  const api = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown, cookie = admin) => {
    const response = await call(`/api/bukuwarga${path}`, { method, body, cookie })
    return { status: response.status, data: await response.json<T & { error?: string }>() }
  }
  /** The body of a call that must succeed. */
  const ok = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown, cookie = admin): Promise<T> => {
    const { status, data } = await api<T>(method, path, body, cookie)
    if (status >= 300) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(data)}`)
    return data
  }
  /** Signs in a member and gives them `role`. */
  const officer = async (role: StaffRole | null, name = role ?? 'tamu') => {
    const cookie = await accountSession(admin, name, 'member')
    const id = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', name).one().id)
    if (role) await ok('PUT', `/staff/${id}`, { role })
    return { cookie, id }
  }
  const house = (number: string, more: Record<string, unknown> = {}) => ok<HouseDetail>('POST', '/houses', { number, headName: `Warga ${number}`, phone: '0812 3456 7890', ...more })
  /** Monthly dues of Rp50.000 (vacant Rp20.000), moved back to `start` by a direct row: the API only starts dues now or later. */
  const dues = async (name = 'Iuran bulanan', start = month(-5)) => {
    const type = await ok<DuesType>('POST', '/dues/types', { name, kind: 'monthly', startMonth: MONTH, amount: 50_000, vacantAmount: 20_000 })
    await withSql(sql => { sql.exec('UPDATE bukuwarga_dues_types SET start_month = ? WHERE id = ?', start, type.id); sql.exec('UPDATE bukuwarga_dues_rates SET from_month = ? WHERE type_id = ?', start, type.id) })
    return type.id
  }
  const owes = (id: number) => ok<HouseDues>('GET', `/houses/${id}/dues`)
  const pay = (houseId: number, total: number, more: Record<string, unknown> = {}) => api<{ id: number; number: string; token: string }>('POST', '/payments', { houseId, total, date: TODAY, method: 'tunai', ...more })
  return { dues, owes, pay, admin, adminId: user.id, api, ok, officer, house }
}
export type World = Awaited<ReturnType<typeof world>>

/** One account per role, made by direct rows (faster than signing each in), as user ids. */
export async function everyRole(adminId: number): Promise<Record<Role | 'none', number>> {
  return withSql(sql => {
    const add = (name: string) => sql.exec<{ id: number }>("INSERT INTO users (username, password_hash, role, active, must_change_password) VALUES (?, 'x', 'member', 1, 0) RETURNING id", name).one().id
    const ids = { admin: adminId, none: add('tanpa-peran') } as Record<Role | 'none', number>
    for (const role of STAFF_ROLES) { ids[role] = add(role); sql.exec('INSERT INTO bukuwarga_staff (user_id, role) VALUES (?, ?)', ids[role], role) }
    return ids
  })
}

/** Takes a backup, loads it into an empty second Durable Object, and runs `fn` there. */
export async function restored<T>(fn: (sql: SqlStorage) => T): Promise<T> {
  const skip = ['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;']
  const dump = (await withSql(sql => [...dumpChunks(sql, { appName: 'BukuWarga', username: 'admin', now: new Date() })].join(''))).split('\n').filter(line => !skip.includes(line)).join('\n')
  return runInDurableObject(env.DB.get(env.DB.idFromName('restored')), async (_, { storage }) => {
    await storage.deleteAll()
    storage.transactionSync(() => { storage.sql.exec('PRAGMA defer_foreign_keys = ON'); storage.sql.exec(dump) })
    forgetLedger(storage.sql)
    return fn(storage.sql)
  })
}
