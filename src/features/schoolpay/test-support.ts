import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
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
