import type { Handler } from 'hono'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { respond } from '../expenses/index'

export const POST: Handler<Env> = async (c) => respond(c, await database(c.env).catatbarengCreateCategory(sessionToken(c), await jsonInput(c)))
