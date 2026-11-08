import type { Context } from 'hono'
import type { Env } from '@/server/types'

export const invalid = (c: Context<Env>) => c.json({ error: 'Data tidak valid.' }, 400)
export const noContent = (c: Context<Env>) => c.body(null, 204)

/** The `:id` path parameter. The route pattern guarantees it exists; an unknown id is answered with 404 by the data layer. */
export const idOf = (c: Context<Env>) => c.req.param('id') ?? ''
