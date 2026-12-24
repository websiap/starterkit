import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { reply } from '../../../http'

export const GET: Handler<Env> = async c => c.json(await database(c.env).urunjawabMyProfile(c.get('user').id))
export const PUT: Handler<Env> = async c => reply(c, await database(c.env).urunjawabSaveBio(c.get('user').id, (await jsonInput(c))?.bio))
