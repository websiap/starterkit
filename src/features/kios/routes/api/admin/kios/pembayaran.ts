import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { forgetStorefront } from '@/features/kios/public-cache'
import { readPaymentSettings } from '@/features/kios/order'

/** Bank accounts, unique code, and expiry for /admin/settings/payment, with whether email is set up. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).kiosPaymentSettings())

/** `{ accounts: [{ id, bank, name, number }], uniqueCode, expiryHours }`. */
export const PUT: Handler<Env> = async (c) => {
  const input = readPaymentSettings(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 422)
  const saved = await database(c.env).kiosSavePaymentSettings(c.get('user').id, input.value)
  forgetStorefront()
  return c.json(saved)
}
