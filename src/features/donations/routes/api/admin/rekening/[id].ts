import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// One manual-transfer bank account (INVENTORY 6.1). Administrator only.
const idOf = (value: string | undefined) => {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

// Edits an account: `{ label, number, holder, active? }`.
export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return c.json({ error: 'Rekening tidak ditemukan.' }, 404)
  const accounts = await database(c.env).donationsSavePaymentAccount(c.get('user').id, id, await c.req.json().catch(() => null))
  if ('error' in accounts) return c.json({ error: accounts.error }, accounts.status)
  return c.json({ accounts })
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return c.json({ error: 'Rekening tidak ditemukan.' }, 404)
  const accounts = await database(c.env).donationsDeletePaymentAccount(c.get('user').id, id)
  if ('error' in accounts) return c.json({ error: accounts.error }, accounts.status)
  return c.json({ accounts })
}
