import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parsePaymentMade } from '@/features/purchases/contract'

/** Payments made: `?q=&credit=open&from=&to=&sort=&page=&size=&contact=` (`contact` is a vendor's id). */
export const GET: Handler<Env> = async (c) => {
  const url = new URL(c.req.url)
  const contact = Number(url.searchParams.get('contact'))
  return c.json(await database(c.env).purchasesPayments(url.search, Number.isSafeInteger(contact) && contact > 0 ? contact : null))
}

export const POST: Handler<Env> = async (c) => {
  const input = parsePaymentMade(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).purchasesSavePayment(c.get('user').id, input), 201)
}
