import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'

// The campaign's donation form (INVENTORY 3.1–3.11, the prototype's "Formulir donasi"): GET returns the current
// version; PUT validates the whole payload against the fixed allowlist and stores it as a new immutable version —
// the server, not the editor, decides what a form is (DESIGN §6).
export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const form = await database(c.env).donationsForm(id)
  if (form === null || 'error' in form) return c.json({ error: 'Tidak ditemukan.' }, 404)
  return c.json({ form })
}

export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const form = await database(c.env).donationsSaveForm(c.get('user').id, id, await jsonInput(c))
  if ('error' in form) return c.json({ error: form.error }, form.status)
  return c.json({ form })
}
