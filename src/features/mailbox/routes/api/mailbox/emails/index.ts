import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseMailQuery } from '@/features/mailbox/contract'
import { badRequest, caller } from '@/features/mailbox/http'

export const GET: Handler<Env> = async (c) => {
  const query = parseMailQuery(new URL(c.req.url).searchParams)
  if (!query) return badRequest(c, 'Filter surat tidak valid.')
  return c.json(await database(c.env).mailboxListEmails(caller(c), query))
}
