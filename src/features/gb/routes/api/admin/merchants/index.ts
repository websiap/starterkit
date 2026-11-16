import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseMerchant } from '@/features/gb/merchants/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { randomId } from '@/features/gb/crypto'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).gbListMerchants())

export const POST: Handler<Env> = async (c) => {
  const input = parseMerchant(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return c.json(await database(c.env).gbCreateMerchant(`m-${randomId(8)}`, input, Date.now()), 201)
}
