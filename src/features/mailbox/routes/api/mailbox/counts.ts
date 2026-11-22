import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseAccount } from '@/features/mailbox/contract'
import { badRequest, caller } from '@/features/mailbox/http'

export const GET: Handler<Env> = async (c) => {
  const account = parseAccount(new URL(c.req.url).searchParams)
  return account === null ? badRequest(c, 'Akun tidak valid.') : c.json(await database(c.env).mailboxCounts(caller(c), account))
}
