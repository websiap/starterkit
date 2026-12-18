import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply } from '@/features/memokit/http'

export const GET: Handler<Env> = async c => reply(c, await database(c.env).memokitGetDoc(c.get('user').id, c.req.param('slug')!))
export const PUT: Handler<Env> = async c => reply(c, await database(c.env).memokitSaveDoc(c.get('user').id, await body(c), c.req.param('slug')!))
export const DELETE: Handler<Env> = async c => reply(c, await database(c.env).memokitDeleteDoc(c.get('user').id, c.req.param('slug')!))
