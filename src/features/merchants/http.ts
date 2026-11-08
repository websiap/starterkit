import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { MERCHANT_ID } from './contract'

/** The `:id` route parameter when it has the merchant id shape; null otherwise. */
export const merchantParam = (c: Context<Env>) => {
  const id = c.req.param('id') ?? ''
  return MERCHANT_ID.test(id) ? id : null
}
export const merchantMissing = (c: Context<Env>) => c.json({ error: 'Merchant tidak ditemukan.' }, 404)
