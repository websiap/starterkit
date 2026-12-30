import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { positiveId } from '../../../../contract'
import { reply } from '../../../../http'

export const GET: Handler<Env> = async c => reply(c, await database(c.env).urunjawabDeleted(c.get('user').id, positiveId(c.req.query('halaman')) ?? 1))
