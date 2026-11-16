import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export const POST: Handler<Env> = async c => {
  let form: FormData
  try { form = await c.req.raw.formData() } catch { return c.text('Bad Request', 400) }
  const fields: Record<string, string> = {}
  for (const [key, value] of form.entries()) {
    if (typeof value !== 'string' || Object.hasOwn(fields, key)) return c.text('Bad Request', 400)
    fields[key] = value
  }
  const { status, text } = await database(c.env).infaqlinkHandleCallback(fields)
  return c.text(text, status as 200 | 400 | 503)
}
