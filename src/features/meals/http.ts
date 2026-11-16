import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { isNotFound } from './server'

export const invalid = (c: Context<Env>) => c.json({ error: 'Data tidak valid.' }, 400)
export const noContent = (c: Context<Env>) => c.body(null, 204)

/** The `:id` path parameter. The route pattern guarantees it exists; an unknown id is answered with 404 by the data layer. */
export const idOf = (c: Context<Env>) => c.req.param('id') ?? ''

/** A meal route: a record that is missing or someone else's (NotFoundError in server.ts, thrown across RPC) answers 404. */
export const route = (handler: Handler<Env>): Handler<Env> => async (c, next) => {
  try {
    return await handler(c, next)
  } catch (error) {
    if (isNotFound(error)) return c.json({ error: 'Data tidak ditemukan.' }, 404)
    throw error
  }
}
