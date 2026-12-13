import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseFolderInput } from '@/features/flowkit/contract'

const parseId = (raw: string | undefined) => {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

export const PATCH: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'Folder tidak ditemukan.' }, 404)
  const input = parseFolderInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Nama folder tidak valid (1–80 karakter).' }, 400)
  const folder = await database(c.env).flowkitRenameFolder(user.id, id, input.name)
  if (!folder) return c.json({ error: 'Folder tidak ditemukan.' }, 404)
  return c.json({ folder })
}

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'Folder tidak ditemukan.' }, 404)
  const deleted = await database(c.env).flowkitDeleteFolder(user.id, id)
  if (!deleted) return c.json({ error: 'Folder tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
