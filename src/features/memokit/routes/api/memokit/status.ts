import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { reply } from '@/features/memokit/http'

export const GET: Handler<Env> = async c => reply(c, await database(c.env).memokitVectorStatus(c.get('user').id))
