import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseMerchant } from '@/features/merchants/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { randomId } from '@/server/crypto'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).listMerchants(c.get('user').id))

export const POST: Handler<Env> = async (c) => {
  const input = parseMerchant(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return c.json(await database(c.env).createMerchant(c.get('user').id, `m-${randomId(8)}`, input, Date.now()), 201)
}
