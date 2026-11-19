import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseVendorCredit } from '@/features/purchases/contract'

/** Vendor credits: `?q=&status=open|closed&from=&to=&sort=&page=&size=&contact=` (`contact` is a vendor's id). */
export const GET: Handler<Env> = async (c) => {
  const url = new URL(c.req.url)
  const contact = Number(url.searchParams.get('contact'))
  return c.json(await database(c.env).purchasesVendorCredits(url.search, Number.isSafeInteger(contact) && contact > 0 ? contact : null))
}

export const POST: Handler<Env> = async (c) => {
  const input = parseVendorCredit(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).purchasesSaveVendorCredit(c.get('user').id, input), 201)
}
