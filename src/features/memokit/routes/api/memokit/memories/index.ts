import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply } from '@/features/memokit/http'
import { queryInput } from '@/features/memokit/contract'

export const GET: Handler<Env> = async c => {
  const input = queryInput(new URL(c.req.url).searchParams)
  const db = database(c.env)
  const uid = c.get('user').id
  return reply(c, input.query ? await db.memokitRecall(uid, input) : await db.memokitListMemories(uid, input))
}

export const POST: Handler<Env> = async c => reply(c, await database(c.env).memokitCreateMemory(c.get('user').id, await body(c)), 201)
