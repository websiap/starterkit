import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { body, reply } from '@/features/memokit/http'

export const POST: Handler<Env> = async c => reply(c, await database(c.env).memokitRecall(c.get('user').id, await body(c)))
