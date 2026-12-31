import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest, mailDeliverSoon } from '@/features/shopkit/http'
import { notifyBuyer } from '@/features/shopkit/notifications'
import { parseCheckout } from '@/features/shopkit/order'
import { verifyTurnstile } from '@/features/shopkit/turnstile'
import { database } from '@/server/db'

// Public: Buat Pesanan. The Durable Object re-checks everything in one write; a visitor may create a limited number
// of orders per 15 minutes.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const hash = await customerHash(c)
  const parsed = parseCheckout(input, { allowLooseEmail: Boolean(hash) })
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  // Captcha Checkout: with a secret set, the page's Turnstile token must pass before anything is written.
  const db = database(c.env)
  const secret = await db.shopkitTurnstileSecret()
  if (secret) {
    const token = input?.turnstile
    if (!await verifyTurnstile(secret, typeof token === 'string' ? token : '', c.req.header('CF-Connecting-IP') ?? '')) {
      return c.json({ error: 'Verifikasi keamanan gagal atau kedaluwarsa. Tunggu centang verifikasi selesai, lalu coba lagi.', turnstile: true }, 400)
    }
  }
  const result = await db.shopkitCreateOrder(parsed.value, clientKey(c), hash, notifyBuyer(new URL(c.req.url).origin))
  if ('created' in result) { mailDeliverSoon(c); return c.json(result.created, 201) }
  if ('errors' in result) return c.json(result, 422)
  if ('conflict' in result) return c.json(result.conflict, 409)
  return c.json({ error: result.limited }, 429)
}
