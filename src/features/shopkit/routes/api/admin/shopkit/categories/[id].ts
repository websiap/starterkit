import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { idParam, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const result = id === null ? null : await database(c.env).shopkitSaveCategory(await jsonInput(c), id)
  if (!result) return notFound(c, 'Kategori')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

/** Its products stay, without a category. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id !== null && await database(c.env).shopkitDeleteCategory(id) ? c.json({ ok: true }) : notFound(c, 'Kategori')
}
