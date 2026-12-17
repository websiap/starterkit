import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { normalizeCode, VOUCHER_MESSAGES } from '@/features/kios/voucher'

// Public: the checkout's "Pakai" (SPEC 12). Answers the voucher's terms so the summary can show the discount; the
// order write checks the voucher again. Counted per client (vouchers.ts).
export const access = 'public'

/** `{ product, code }` → `{ code, name, kind, value, maxAmount, minTotal }`. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const product = typeof input?.product === 'string' && /^[a-z0-9]{12}$/.test(input.product) ? input.product : null
  if (!product) return c.json({ error: 'Produk tidak ditemukan.' }, 404)
  const code = normalizeCode(input?.code)
  if (!code || code.length > 40) return c.json({ error: VOUCHER_MESSAGES.missing }, 422)
  const result = await database(c.env).kiosCheckVoucher(product, code, clientKey(c))
  if (!result) return c.json({ error: 'Produk tidak ditemukan.' }, 404)
  return result.ok ? c.json(result.value) : c.json({ error: result.error }, result.status)
}
