import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Template Email: every template with its text in use, whether mail is on, and where staff emails go. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListEmailTemplates())
