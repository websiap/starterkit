import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/**
 * Duitku's payment callback, a form post from Duitku's servers. It is the plugin's `serverApi`: no session or browser
 * checks; the Durable Object checks Duitku's signature with the stored key, then the amount.
 */
export const POST: Handler<Env> = async (c) => {
  let form: FormData
  try { form = await c.req.raw.formData() } catch { return c.text('Bad Request', 400) }
  const fields: Record<string, string> = {}
  for (const [key, value] of form.entries()) {
    if (typeof value !== 'string' || Object.hasOwn(fields, key)) return c.text('Bad Request', 400)
    fields[key] = value
  }
  const { status, text } = await database(c.env).eventDuitkuCallback(fields)
  return c.text(text, status as 200 | 400 | 404 | 503)
}
