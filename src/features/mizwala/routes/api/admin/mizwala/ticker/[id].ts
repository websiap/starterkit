import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseTickerRow } from '@/features/mizwala/contract'

const NOT_FOUND = { error: 'Baris teks berjalan tidak ditemukan.' }
const id = (value: string) => /^\d{1,9}$/.test(value) ? Number(value) : null

/** `{ move: 'up' | 'down' }` reorders; otherwise `{ label, text, enabled }` replaces the row. */
export const PATCH: Handler<Env> = async (c) => {
  const rowId = id(c.req.param('id') ?? '')
  const body = await jsonInput(c)
  if (rowId === null || !body) return c.json(NOT_FOUND, 404)
  const db = database(c.env)
  if (body.move === 'up' || body.move === 'down') {
    const result = await db.mizwalaMoveTicker(rowId, body.move === 'up' ? -1 : 1)
    return result ? c.json(result) : c.json(NOT_FOUND, 404)
  }
  const input = parseTickerRow(body)
  if (!input) return c.json({ error: 'Isi teks (1–300 karakter); label paling panjang 40 karakter.' }, 400)
  const result = await db.mizwalaUpdateTicker(rowId, input)
  return result ? c.json(result) : c.json(NOT_FOUND, 404)
}

export const DELETE: Handler<Env> = async (c) => {
  const rowId = id(c.req.param('id') ?? '')
  const result = rowId === null ? null : await database(c.env).mizwalaDeleteTicker(rowId)
  return result ? c.json(result) : c.json(NOT_FOUND, 404)
}
