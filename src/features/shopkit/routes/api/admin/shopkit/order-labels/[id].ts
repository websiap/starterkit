import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { notFound } from '@/features/shopkit/http'
import { parseLabelSet } from '@/features/shopkit/label'
import { database } from '@/server/db'

const idOf = (text: string | undefined) => (text && /^[1-9]\d{0,9}$/.test(text) ? Number(text) : null)

export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return notFound(c, 'Label')
  const parsed = parseLabelSet(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveLabelSet(parsed.value, id)
  if (!result) return notFound(c, 'Label')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

/** Deletes a set; orders lose its status with it. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  return id !== null && await database(c.env).shopkitDeleteLabelSet(id) ? c.json({ ok: true }) : notFound(c, 'Label')
}
