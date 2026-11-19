import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseBankTransaction } from '@/features/banking/contract'

/** Cash and bank transactions: `?q=&kind=&from=&to=&sort=&page=&size=&account=` (`account` keeps those that move that account). */
export const GET: Handler<Env> = async (c) => {
  const url = new URL(c.req.url)
  const account = Number(url.searchParams.get('account'))
  return c.json(await database(c.env).bankingTransactions(url.search, Number.isSafeInteger(account) && account > 0 ? account : null))
}

export const POST: Handler<Env> = async (c) => {
  const input = parseBankTransaction(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).bankingSaveTransaction(c.get('user').id, input), 201)
}
