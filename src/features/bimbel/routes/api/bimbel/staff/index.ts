import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, branchQuery, reply, userId } from '@/features/bimbel/http'

export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  if (branch === false) return c.json({ error: 'Cabang tidak valid.' }, 400)
  return reply(c, await database(c.env).bimbelStaffList(userId(c), branch))
}

export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelStaffCreate(userId(c), input), 201)
}
