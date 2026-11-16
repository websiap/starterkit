import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseMerchant } from '@/features/gb/merchants/contract'
import { merchantMissing, merchantParam } from '@/features/gb/merchants/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const merchant = id && await database(c.env).gbGetMerchant(id)
  return merchant ? c.json(merchant) : merchantMissing(c)
}

export const PUT: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  if (!id) return merchantMissing(c)
  const input = parseMerchant(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const merchant = await database(c.env).gbUpdateMerchant(id, input, Date.now())
  return merchant ? c.json(merchant) : merchantMissing(c)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  return id && await database(c.env).gbDeleteMerchant(id) ? c.json({ deleted: true }) : merchantMissing(c)
}
