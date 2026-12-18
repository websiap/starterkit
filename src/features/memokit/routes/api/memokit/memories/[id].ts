import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply } from '@/features/memokit/http'
import { fail } from '@/features/memokit/contract'

export const GET: Handler<Env> = async c => {
  const memory = await database(c.env).memokitGetMemory(c.get('user').id, Number(c.req.param('id')))
  return reply(c, memory ?? fail('Memori tidak ditemukan.', 404))
}

export const PATCH: Handler<Env> = async c => reply(c, await database(c.env).memokitUpdateMemory(c.get('user').id, Number(c.req.param('id')), await body(c)))
export const DELETE: Handler<Env> = async c => reply(c, await database(c.env).memokitForgetMemory(c.get('user').id, Number(c.req.param('id')), c.req.query('reason')))
