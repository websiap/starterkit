import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply } from '@/features/memokit/http'

export const GET: Handler<Env> = async c => reply(c, await database(c.env).memokitListTombstones(c.get('user').id))
