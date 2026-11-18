import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const access = 'public'

/** A WebSocket that says "changed" when the order's payment status moves (`?t=` is the order's token). */
export const GET: Handler<Env> = (c) => database(c.env).fetch(c.req.raw)
