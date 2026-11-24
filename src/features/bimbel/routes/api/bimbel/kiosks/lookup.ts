import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/bimbel/http'

/** `?code=XXXX-XXXX`: the browser and system behind a pending pairing code. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelKioskLookup(userId(c), c.req.query('code') ?? ''))
