import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { branchQuery, reply, userId } from '@/features/bimbel/http'

/** `Menunggu verifikasi`: transfers not yet found on the bank statement. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelTransferList(userId(c), branch))
}
