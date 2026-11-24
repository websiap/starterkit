import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

/** Takes back the caller's own latest action. Refused (409) when someone changed the same records since. */
export const POST: Handler<Env> = async (c) => respond(c, await database(c.env).silsilahUndo(actorOf(c)))
