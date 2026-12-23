import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, branchQuery, reply, userId } from '@/features/bimbel/http'

/** Programs with their fee items and prices. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelProgramList(userId(c), branch))
}

export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelProgramCreate(userId(c), input), 201)
}
