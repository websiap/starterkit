import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseGroupInput, parsePositiveId } from '@/features/alurkerja/contract'

export const PUT: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Grup tidak ditemukan.' }, 404)
  const input = parseGroupInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi nama grup (maks. 80 karakter) dan deskripsi (maks. 300 karakter).' }, 400)
  const result = await database(c.env).alurkerjaSaveGroup(input, id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Grup tidak ditemukan.' }, 404)
  const deleted = await database(c.env).alurkerjaDeleteGroup(id)
  return deleted ? c.json({ ok: true }) : c.json({ error: 'Grup tidak ditemukan.' }, 404)
}
