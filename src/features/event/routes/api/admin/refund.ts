import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The events with orders that wait for a refund. Under /api/admin: only a Pengelola may record one. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).eventWaitingRefunds())
