import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { notFound } from '@/features/shopkit/http'
import { parseSpecTable } from '@/features/shopkit/spec'
import { database } from '@/server/db'

const idOf = (text: string | undefined) => (text && /^[1-9]\d{0,9}$/.test(text) ? Number(text) : null)

export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return notFound(c, 'Spesifikasi')
  const parsed = parseSpecTable(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveSpecTable(parsed.value, id)
  if (!result) return notFound(c, 'Spesifikasi')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

/** Deletes a table; products that showed it show none. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  return id !== null && await database(c.env).shopkitDeleteSpecTable(id) ? c.json({ ok: true }) : notFound(c, 'Spesifikasi')
}
