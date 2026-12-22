import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseLook } from '@/features/mizwala/lib/look'
import { screenName } from '@/features/mizwala/contract'

const NOT_FOUND = { error: 'Layar tidak ditemukan.' }
const id = (value: string) => /^\d{1,9}$/.test(value) ? Number(value) : null

/** `{ name }` renames; `{ revoked: true }` revokes (the TV keeps showing its content and shows a new
 * code); `{ look: { template, palette } }` gives the TV its own look (null: the general one). */
export const PATCH: Handler<Env> = async (c) => {
  const screenId = id(c.req.param('id') ?? '')
  const body = await jsonInput(c)
  if (screenId === null || !body) return c.json(NOT_FOUND, 404)
  const db = database(c.env)
  if (body.revoked === true) {
    if (!await db.mizwalaRevokeScreen(screenId)) return c.json(NOT_FOUND, 404)
  } else if ('look' in body) {
    const look = parseLook(body.look)
    if ('error' in look) return c.json(look, 400)
    if (!await db.mizwalaSetScreenLook(screenId, look)) return c.json(NOT_FOUND, 404)
  } else {
    const name = screenName(body.name)
    if (!name) return c.json({ error: 'Nama layar 1–60 karakter.' }, 400)
    if (!await db.mizwalaRenameScreen(screenId, name)) return c.json(NOT_FOUND, 404)
  }
  return c.json(await db.mizwalaScreens())
}

/** Removes a revoked screen from the list. */
export const DELETE: Handler<Env> = async (c) => {
  const screenId = id(c.req.param('id') ?? '')
  if (screenId === null || !await database(c.env).mizwalaDeleteScreen(screenId)) return c.json({ error: 'Cabut layar dulu sebelum menghapusnya.' }, 404)
  return c.json(await database(c.env).mizwalaScreens())
}
