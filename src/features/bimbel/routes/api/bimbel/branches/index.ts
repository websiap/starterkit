import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/bimbel/http'

export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelBranchList(userId(c)))

export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelBranchCreate(userId(c), input), 201)
}
