import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseId, parseTokenPatch } from '@/features/sheetapi/contract'

export const PATCH: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  const patch = parseTokenPatch(await c.req.json().catch(() => null))
  if (!id || !patch) return c.json({ error: 'Perubahan token tidak valid.' }, 400)
  const row = await database(c.env).sheetapiUpdateToken(id, patch)
  return row ? c.json(row) : c.json({ error: 'Token atau akun Google tidak ditemukan.' }, 404)
}

export const DELETE: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID token tidak valid.' }, 400)
  return await database(c.env).sheetapiDeleteToken(id) ? c.json({ deleted: true }) : c.json({ error: 'Token tidak ditemukan.' }, 404)
}
