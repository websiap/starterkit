import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isPlainObject, LIMITS, type JsonObject } from '@/features/flowkit/contract'

const parseId = (raw: string | undefined) => {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

export const PATCH: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'Koneksi tidak ditemukan.' }, 404)
  const raw = await c.req.json().catch(() => null)
  if (!isPlainObject(raw) || typeof raw.name !== 'string') return c.json({ error: 'Data koneksi tidak valid.' }, 400)
  const name = raw.name.trim()
  if (!name || name.length > LIMITS.connectionName) return c.json({ error: 'Nama koneksi tidak valid.' }, 400)

  let credentials: JsonObject | undefined = undefined
  if (raw.credentials !== undefined) {
    if (!isPlainObject(raw.credentials) || JSON.stringify(raw.credentials).length > LIMITS.credentialsBytes) {
      return c.json({ error: 'Kredensial tidak valid.' }, 400)
    }
    credentials = raw.credentials as JsonObject
  }
  let meta: JsonObject | undefined = undefined
  if (raw.meta !== undefined) {
    if (!isPlainObject(raw.meta)) return c.json({ error: 'Metadata tidak valid.' }, 400)
    meta = raw.meta as JsonObject
  }

  const connection = await database(c.env).flowkitUpdateConnection(user.id, id, { name, credentials, meta })
  if (!connection) return c.json({ error: 'Koneksi tidak ditemukan.' }, 404)
  return c.json({ connection })
}

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'Koneksi tidak ditemukan.' }, 404)
  const deleted = await database(c.env).flowkitDeleteConnection(user.id, id)
  if (!deleted) return c.json({ error: 'Koneksi tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
