import { COUPON_INPUT_MAX } from '@/features/shopkit/affiliate-contract'
import { isCheckoutPayment } from '@/features/shopkit/payment'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCartLines } from '@/features/shopkit/cart-pricing'
import { customerHash, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: the checkout page's prices, shipping choices for the kecamatan, and payment methods. Reads only.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const lines = parseCartLines(body)
  const { district, shipping, payment, coupon, email, po, useBalance } = (body ?? {}) as Record<string, unknown>
  if (!lines || (district !== null && district !== undefined && typeof district !== 'string')) return invalidRequest(c)
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
  const choice = {
    shipping: str(shipping, 30) || null,
    payment: isCheckoutPayment(payment) ? payment : null,
    coupon: str(coupon, COUPON_INPUT_MAX),
    email: str(email, 120),
    po: typeof po === 'string' ? po.slice(0, 20) : undefined,
    useBalance: useBalance === true,
  }
  const preview = await database(c.env).shopkitCheckoutPreview(lines, typeof district === 'string' ? district.slice(0, 20) : null, await customerHash(c), choice)
  return c.json(preview, 'error' in preview ? 409 : 200, { 'Cache-Control': 'no-store' })
}
