import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCategory } from '@/features/event/contract'
import { bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

const missing = (c: Context<Env>) => c.json({ error: 'Kategori tidak ditemukan.' }, 404)

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const categoryId = idParam(c, 'categoryId')
  if (id === null || categoryId === null) return invalidId(c)
  const input = parseCategory(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  return await database(c.env).eventSaveCategory(id, input, categoryId) ? c.json({ saved: true }) : missing(c)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const categoryId = idParam(c, 'categoryId')
  if (id === null || categoryId === null) return invalidId(c)
  const result = await database(c.env).eventDeleteCategory(id, categoryId)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json({ deleted: true }) : missing(c)
}
