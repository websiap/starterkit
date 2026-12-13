import type { Context } from 'hono'
import type { Env } from '@/server/types'

/** The `:id` of a route, or null when it is not a record number. */
export const linkId = (c: Context<Env>) => {
  const id = c.req.param('id')
  return id && /^[1-9]\d{0,14}$/.test(id) ? Number(id) : null
}
