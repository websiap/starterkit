import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The adzan files and every playlist, for the Audio page. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaAudio())
