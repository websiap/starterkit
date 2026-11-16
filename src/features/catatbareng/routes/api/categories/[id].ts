import type { Handler } from 'hono'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { respond } from '../expenses/index'

export const PUT: Handler<Env> = async (c) => respond(c, await database(c.env).catatbarengUpdateCategory(sessionToken(c), c.req.param('id'), await jsonInput(c)))
