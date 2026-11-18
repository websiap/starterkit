import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Tests the saved Duitku credentials against Duitku (creates nothing). */
export const POST: Handler<Env> = async (c) => c.json(await database(c.env).eventTestDuitku())
