import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { mailDeliverSoon } from '@/features/shopkit/http'
import { database } from '@/server/db'

/**
 * Duitku's payment callback, a form post from its servers (the plugin's `serverApi`: no session or browser checks).
 * The Durable Object checks the signature, then asks Duitku itself. Anything but 200 makes Duitku send it again.
 */
export const POST: Handler<Env> = async (c) => {
  const form = await c.req.raw.formData().catch(() => null)
  if (!form) return c.text('Bad Request', 400)
  const fields: Record<string, string> = {}
  for (const [key, value] of form.entries()) {
    if (typeof value !== 'string' || Object.hasOwn(fields, key)) return c.text('Bad Request', 400)
    fields[key] = value
  }
  const { status, text } = await database(c.env).shopkitDuitkuCallback(fields)
  if (status === 200) mailDeliverSoon(c)
  return c.text(text, status)
}
