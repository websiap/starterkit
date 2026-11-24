import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
import { PASSWORD, accountSession, bootstrapAdmin } from '../../../tests/helpers'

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
