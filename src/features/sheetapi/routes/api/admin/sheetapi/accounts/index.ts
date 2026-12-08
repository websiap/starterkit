import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseAccountInput } from '@/features/sheetapi/contract'

export const GET: Handler<Env> = async c => {
  const db = database(c.env)
  const url = new URL(c.req.url)
  return c.json(url.searchParams.get('all') === '1' ? await db.sheetapiListAccounts() : await db.sheetapiAccountsPage(url.search))
}

export const POST: Handler<Env> = async c => {
  const input = parseAccountInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Nama atau kredensial akun Google tidak valid.' }, 400)
  return c.json(await database(c.env).sheetapiCreateAccount(input), 201)
}
