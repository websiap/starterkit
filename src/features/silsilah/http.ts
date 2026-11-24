// Helpers of the API routes (the Worker side): the caller as an `Actor`, and errors as JSON.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { isError, type Actor } from './contract'

export const actorOf = (c: Context<Env>): Actor => {
  const user = c.get('user')
  return { id: user.id, name: user.username, admin: user.role === 'admin' }
}

/** The result of an RPC method as JSON: its error with its status, or the value. */
export const respond = (c: Context<Env>, result: unknown, status: 200 | 201 = 200) =>
  isError(result) ? c.json({ error: result.error }, result.status) : c.json(result as object, status)

/** Ids are UUIDs made here, or the ids of an imported archive: letters, digits, `-` and `_`. */
export const idParam = (c: Context<Env>, name = 'id'): string | null => {
  const id = c.req.param(name)
  return id && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null
}

export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)

/** The `version` of a delete, from the query string. */
export const versionQuery = (c: Context<Env>): number | null => {
  const raw = c.req.query('version')
  return raw && /^\d{1,15}$/.test(raw) ? Number(raw) : null
}
export const versionMissing = (c: Context<Env>) => c.json({ error: 'Versi data tidak ada. Muat ulang halaman.' }, 400)
