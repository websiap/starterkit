import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseMerchant } from '@/features/merchants/contract'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const merchant = id && await database(c.env).getMerchant(c.get('user').id, id)
  return merchant ? c.json(merchant) : merchantMissing(c)
}

export const PUT: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  if (!id) return merchantMissing(c)
  const input = parseMerchant(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const merchant = await database(c.env).updateMerchant(c.get('user').id, id, input, Date.now())
  return merchant ? c.json(merchant) : merchantMissing(c)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  return id && await database(c.env).deleteMerchant(c.get('user').id, id) ? c.json({ deleted: true }) : merchantMissing(c)
}
