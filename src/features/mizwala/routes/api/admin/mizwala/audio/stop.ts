import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Connected screens stop the audio playing now. Answers how many screens heard it. */
export const POST: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaStopAudio())
