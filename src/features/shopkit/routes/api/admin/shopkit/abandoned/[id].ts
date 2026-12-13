import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

export const DELETE: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const result = Number.isInteger(id) ? await database(c.env).shopkitDeleteAbandoned(id) : null
  return result ? c.json(result) : notFound(c, 'Checkout')
}
