import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseReceipt } from '@/features/sales/contract'

/** Sales receipts: `?q=&from=&to=&sort=&page=&size=&contact=` (`contact` is a customer's id). */
export const GET: Handler<Env> = async (c) => {
  const url = new URL(c.req.url)
  const contact = Number(url.searchParams.get('contact'))
  return c.json(await database(c.env).salesReceipts(url.search, Number.isSafeInteger(contact) && contact > 0 ? contact : null))
}

export const POST: Handler<Env> = async (c) => {
  const input = parseReceipt(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).salesSaveReceipt(c.get('user').id, input), 201)
}
