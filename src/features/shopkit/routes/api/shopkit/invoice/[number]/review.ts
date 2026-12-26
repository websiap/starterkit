import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { buyerAnswer } from '@/features/shopkit/http'
import { parseReview } from '@/features/shopkit/review'
import { database } from '@/server/db'

// Public: Beri Ulasan, for whoever holds the invoice link (`secret` in the body); `product` is the product's code.
export const access = 'public'

async function read(c: Context<Env>) {
  const body = await jsonInput(c) as { secret?: unknown; product?: unknown } | null
  const string = (value: unknown) => (typeof value === 'string' ? value : '')
  return { body, number: c.req.param('number') ?? '', secret: string(body?.secret), product: string(body?.product) }
}

export const PUT: Handler<Env> = async (c) => {
  const { body, number, secret, product } = await read(c)
  const parsed = parseReview(body)
  return buyerAnswer(c, 'errors' in parsed ? parsed : await database(c.env).shopkitSaveReview(number, secret, product, parsed.value, clientKey(c)))
}

export const DELETE: Handler<Env> = async (c) => {
  const { number, secret, product } = await read(c)
  return buyerAnswer(c, await database(c.env).shopkitDeleteReview(number, secret, product))
}
