import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { branchQuery, reply, userId } from '@/features/bimbel/http'

const branchOf = (c: Parameters<Handler<Env>>[0]) => branchQuery(c)

/** The counts a promotion would change, for the confirmation dialog. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchOf(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelPromotionPreview(userId(c), branch))
}

/** Runs the yearly promotion of the branch named by `?cabang=`; once per branch and school year. */
export const POST: Handler<Env> = async (c) => {
  const branch = branchOf(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelPromotionRun(userId(c), branch))
}
