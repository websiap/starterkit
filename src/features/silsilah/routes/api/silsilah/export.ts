import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf } from '@/features/silsilah/http'

/** Every person (with notes) and relationship, for the browser to write `.heritg` and GEDCOM files. Any signed-in account may export. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).silsilahExport(actorOf(c)))
