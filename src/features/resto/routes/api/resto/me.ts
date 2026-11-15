import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Companies and outlets the signed-in user may act in. A starter admin without membership gets none. */
export const GET: Handler<Env> = async c => c.json(await database(c.env).restoMe(c.get('user').id))
