import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { reply } from '@/features/bukuwarga/http'
import { houseSession } from '@/features/bukuwarga/resident-http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const access = 'public'

/** `{ residentName, purpose, details? }`: a house asks for a cover letter (SPEC 8.3). */
export const POST: Handler<Env> = async (c) => reply(c, await database(c.env).bukuwargaLetterRequest(c.req.param('token')!, await houseSession(c), await jsonInput(c)), 201)
